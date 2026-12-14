// app/api/tailored-cv/route.js
//
// "Skräddarsytt CV per ansökan" — cache + generation endpoint.
//
// GET    /api/tailored-cv?jobId=<id>          → cached tailored CV (404 if none)
// POST   /api/tailored-cv                     → generate once, then serve from cache
// POST   /api/tailored-cv { regenerate: true }→ drop the cache entry + regenerate
// DELETE /api/tailored-cv?jobId=<id>          → drop the cache entry
//
// Caching contract (product spec): ONE tailored CV per jobId, generated
// on demand and reused on every re-render / revisit. Regeneration is an
// explicit user action ("Regenerera"), never an implicit side effect of
// opening a modal.
//
// Progress contract: the POST supports NDJSON streaming
// (`Accept: application/x-ndjson`) and emits ONLY real pipeline stages —
// reading (profile + ad loaded), matching (hard-requirement extraction +
// match pass), tailoring (LLM or deterministic fallback), rendering
// (PDF), done. The dashboard's full-screen overlay renders those events;
// no stage is simulated with a timer. A plain JSON request runs the same
// pipeline and returns every stage plus the result, which is what the
// unit/e2e suites and curl use.
//
// Auth: requireAuth — a tailored CV is personal data and the inputs come
// from the user's own stored CV.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getDb } from '@/lib/mongo'
import { tailorCv } from '@/lib/tailored-cv'
import { evaluateRequirementMatch } from '@/lib/hard-requirements'
import { renderCvPdf, cvFileName } from '@/lib/cv-pdf'
import { trackEvent, captureError } from '@/lib/analytics'
import { pdfBytesToBuffer } from '@/lib/pdf-bytes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'tailored_cvs'
const JOB_ID_MAX = 240

// In-flight generation lock so concurrent POSTs for the same user/job
// (e.g. Kör AI + Förbered) share one generation instead of racing.
const generationLocks = new Map()
async function acquireGenerationLock(key) {
  const previous = generationLocks.get(key) || Promise.resolve()
  let resolveLock
  const lock = new Promise((resolve) => { resolveLock = resolve })
  generationLocks.set(key, lock)
  await previous
  return () => {
    resolveLock()
    if (generationLocks.get(key) === lock) generationLocks.delete(key)
  }
}

function badRequest(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status })
}

/** Strip the Mongo `_id` / PDF buffer and expose a stable client shape. */
function toPublic(doc) {
  if (!doc) return null
  return {
    jobId: doc.jobId,
    jobTitle: doc.jobTitle || '',
    jobCompany: doc.jobCompany || '',
    cv: doc.cv || {},
    source: doc.source || 'rules',
    droppedClaims: doc.droppedClaims || [],
    requirementWarning: doc.requirementWarning || null,
    generatedAt: doc.updatedAt || doc.createdAt || null,
    pdfBase64: doc.pdf ? pdfBytesToBuffer(doc.pdf).toString('base64') : null,
  }
}

async function loadContext(userId) {
  const db = await getDb()
  const profile = await db.collection('profiles').findOne({ clerkId: userId })
  return { db, profile }
}

function normaliseJob(input) {
  const job = input && typeof input === 'object' ? input : {}
  const id = String(job.id ?? job.jobId ?? '').trim()
  if (!id || id.length > JOB_ID_MAX) return null
  return {
    id,
    title: String(job.title || '').slice(0, 200),
    company: String(job.company || '').slice(0, 200),
    location: String(job.location || '').slice(0, 200),
    description: String(job.description || '').slice(0, 12000),
    url: String(job.url || job.jobUrl || '').slice(0, 2000),
    source: String(job.source || '').slice(0, 80),
    externalId: job.externalId != null ? String(job.externalId).slice(0, 120) : null,
  }
}

/**
 * The real pipeline as an async generator of stage events. Both the
 * streaming and the JSON branch consume this, so there is exactly one
 * definition of "what happens and in what order".
 */
async function* runPipeline({ db, profile, job, userId }) {
  yield { type: 'stage', stage: 'reading' }

  // ---- matching: hard requirements from the ad, compared with the CV ----
  const requirementWarning = evaluateRequirementMatch({ job, profile: profile || {} })
  yield {
    type: 'stage',
    stage: 'matching',
    hardRequirements: requirementWarning?.hardRequirements?.length || 0,
  }

  // ---- tailoring: LLM + honesty gate, or the deterministic fallback ----
  yield { type: 'stage', stage: 'tailoring' }
  const result = await tailorCv({ profile: profile || {}, job })
  if (!result.ok) {
    yield { type: 'result', ok: false, reason: result.reason || 'not_generated' }
    return
  }

  // ---- rendering: the shared CV template, stored as a PDF per jobId ----
  yield { type: 'stage', stage: 'rendering' }
  const pdf = await renderCvPdf({
    profile: profile || {},
    sections: [
      ...(result.cv.summary
        ? [{ title: 'Profil', paragraphs: [result.cv.summary] }]
        : []),
      ...result.cv.sections.map((section) => ({
        title: section.title,
        paragraphs: section.items,
      })),
      ...(result.cv.skills.length > 0
        ? [{ title: 'Kompetenser', paragraphs: [result.cv.skills.join(' · ')] }]
        : []),
    ],
    footer: `Genererad av JobbPiloten — skräddarsydd för ${job.company || 'tjänsten'}`,
  })

  const now = new Date()
  // `createdAt` lives ONLY in $setOnInsert: Mongo rejects an update where
  // the same path appears in both $set and $setOnInsert
  // ("Updating the path 'createdAt' would create a conflict").
  const doc = {
    clerkId: userId,
    jobId: job.id,
    jobTitle: job.title,
    jobCompany: job.company,
    jobUrl: job.url,
    cv: result.cv,
    source: result.source,
    droppedClaims: result.droppedClaims,
    requirementWarning,
    fileName: cvFileName(job.company),
    pdf: Buffer.from(pdf),
    updatedAt: now,
  }
  await db.collection(COLLECTION).updateOne(
    { clerkId: userId, jobId: job.id },
    { $set: doc, $setOnInsert: { createdAt: now } },
    { upsert: true },
  )

  trackEvent('tailored_cv_generated', {
    source: result.source,
    jobSource: job.source || 'unknown',
    changed: result.cv.changes.length,
    skills: result.cv.skills.length,
    dropped: result.droppedClaims.length,
    unmet: result.cv.unmetRequirements.length,
  })

  yield {
    type: 'result',
    ok: true,
    tailored: toPublic(doc),
  }
}

export async function GET(request) {
  try {
    const { userId, error } = await requireAuth(request)
    if (error) return error
    const jobId = String(new URL(request.url).searchParams.get('jobId') || '').trim()
    if (!jobId) return badRequest('jobId krävs.')
    const { db } = await loadContext(userId)
    const doc = await db.collection(COLLECTION).findOne({ clerkId: userId, jobId })
    if (!doc) {
      return NextResponse.json({ ok: false, reason: 'not_generated' }, { status: 404 })
    }
    return NextResponse.json({ ok: true, tailored: toPublic(doc) })
  } catch (err) {
    captureError(err, { route: 'tailored-cv:GET' })
    return NextResponse.json({ ok: false, error: 'Kunde inte hämta CV:t.' }, { status: 500 })
  }
}

export async function POST(request) {
  let body = {}
  try {
    body = await request.json()
  } catch {
    // An empty body is valid for the "assistant just ran" flow: the
    // dashboard always sends a job, but a stray caller gets a clear 400
    // below rather than a JSON parse crash.
  }
  try {
    const { userId, error } = await requireAuth(request)
    if (error) return error
    const job = normaliseJob(body?.job)
    if (!job) return badRequest('job.id krävs.')
    const regenerate = body?.regenerate === true

    const releaseLock = await acquireGenerationLock(`${userId}:${job.id}:${regenerate ? 'regen' : 'gen'}`)
    let released = false
    const releaseOnce = () => {
      if (released) return
      released = true
      releaseLock()
    }
    let skipFinallyRelease = false
    try {
      const { db, profile } = await loadContext(userId)

      // ---- cache hit: never regenerate on a re-render / revisit ----
      if (!regenerate) {
        const cached = await db.collection(COLLECTION).findOne({ clerkId: userId, jobId: job.id })
        if (cached) {
          releaseOnce()
          return NextResponse.json({ ok: true, cached: true, tailored: toPublic(cached) })
        }
      }

      const wantsStream = String(request.headers.get('accept') || '').includes('application/x-ndjson')
      if (!wantsStream) {
        const stages = []
        let result = null
        for await (const event of runPipeline({ db, profile, job, userId })) {
          if (event.type === 'stage') stages.push(event.stage)
          if (event.type === 'result') result = event
        }
        if (!result || !result.ok) {
          // No CV is a normal state, not an error: the dashboard renders
          // the upload prompt. 200 keeps client error handling honest.
          releaseOnce()
          return NextResponse.json({
            ok: false,
            reason: result?.reason || 'not_generated',
            stages,
          })
        }
        releaseOnce()
        return NextResponse.json({ ok: true, cached: false, stages, tailored: result.tailored })
      }

      skipFinallyRelease = true
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        async start(controller) {
          try {
            for await (const event of runPipeline({ db, profile, job, userId })) {
              controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
            }
          } catch (err) {
            captureError(err, { route: 'tailored-cv:POST:stream' })
            controller.enqueue(
              encoder.encode(
                `${JSON.stringify({ type: 'result', ok: false, reason: 'generation_failed' })}\n`,
              ),
            )
          } finally {
            controller.close()
            releaseOnce()
          }
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
        },
      })
    } catch (err) {
      releaseOnce()
      captureError(err, { route: 'tailored-cv:POST' })
      return NextResponse.json({ ok: false, error: 'Kunde inte skapa CV:t.' }, { status: 500 })
    } finally {
      if (!skipFinallyRelease) releaseOnce()
    }
  } catch (err) {
    captureError(err, { route: 'tailored-cv:POST' })
    return NextResponse.json({ ok: false, error: 'Kunde inte skapa CV:t.' }, { status: 500 })
  }
}

export async function DELETE(request) {
  try {
    const { userId, error } = await requireAuth(request)
    if (error) return error
    const jobId = String(new URL(request.url).searchParams.get('jobId') || '').trim()
    if (!jobId) return badRequest('jobId krävs.')
    const { db } = await loadContext(userId)
    await db.collection(COLLECTION).deleteOne({ clerkId: userId, jobId })
    return NextResponse.json({ ok: true })
  } catch (err) {
    captureError(err, { route: 'tailored-cv:DELETE' })
    return NextResponse.json({ ok: false, error: 'Kunde inte rensa CV:t.' }, { status: 500 })
  }
}
