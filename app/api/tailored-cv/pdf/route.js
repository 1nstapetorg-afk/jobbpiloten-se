// app/api/tailored-cv/pdf/route.js
//
// Download the stored tailored CV for one job as a PDF. The bytes come
// from the cache written by POST /api/tailored-cv, so the download is
// byte-identical to what the extension attaches (no re-render drift).
//
// GET /api/tailored-cv/pdf?jobId=<id>
//   200 application/pdf
//   404 { ok: false, reason: 'not_generated' }

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getDb } from '@/lib/mongo'
import { trackEvent } from '@/lib/analytics'
import { pdfBytesToBuffer } from '@/lib/pdf-bytes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { userId, error } = await requireAuth(request)
    if (error) return error
    const jobId = String(new URL(request.url).searchParams.get('jobId') || '').trim()
    if (!jobId) {
      return NextResponse.json({ ok: false, error: 'jobId krävs.' }, { status: 400 })
    }
    const db = await getDb()
    const doc = await db.collection('tailored_cvs').findOne({ clerkId: userId, jobId })
    if (!doc || !doc.pdf) {
      return NextResponse.json({ ok: false, reason: 'not_generated' }, { status: 404 })
    }
    let pdfBuffer
    try {
      pdfBuffer = pdfBytesToBuffer(doc.pdf)
    } catch (err) {
      console.error('[tailored-cv/pdf] invalid stored pdf:', err?.message || err)
      return NextResponse.json({ ok: false, reason: 'corrupt_pdf' }, { status: 500 })
    }
    trackEvent('tailored_cv_downloaded', { jobId })
    const fileName = doc.fileName || 'jobbpiloten-cv.pdf'
    return new Response(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    console.error('[tailored-cv/pdf] error:', err?.message || err)
    return NextResponse.json({ ok: false, error: 'Kunde inte ladda ner CV:t.' }, { status: 500 })
  }
}
