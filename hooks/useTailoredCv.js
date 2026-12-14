'use client'

// hooks/useTailoredCv.js
//
// Client state machine for "Skräddarsytt CV per ansökan":
//   • generation with REAL pipeline stages streamed from
//     POST /api/tailored-cv (NDJSON) → drives the full-screen overlay
//   • per-jobId cache: a generated CV is reused on every re-render /
//     revisit; only the explicit "Regenerera" action regenerates
//   • preview modal data loading (GET /api/tailored-cv)
//   • extension hand-off: the PDF bytes are posted to the content script
//     (JOBBPILOTEN_ATTACH_CV) so the posting's file input gets the
//     tailored CV automatically
//   • the dismissible "requirements not met" notice, remembered per
//     jobId in localStorage so it is shown at most once per job
//
// The hook owns no UI: components/TailoredCvOverlay.jsx and
// components/TailoredCvModal.jsx render the state, and the dashboard
// decides WHERE the triggers live.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { evaluateRequirementMatch } from '@/lib/hard-requirements'

const DISMISSED_KEY = 'jobbpiloten:dismissedRequirementWarnings'

function readDismissed() {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.map(String) : [])
  } catch (_) {
    return new Set()
  }
}

function writeDismissed(set) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(set).slice(-200)))
  } catch (_) { /* quota / privacy mode — dismissal simply won't persist */ }
}

/** Read an NDJSON stream, invoking `onEvent` per line. Tolerates a
 *  missing body (older proxies) by falling back to a single JSON parse. */
async function consumeNdjson(res, onEvent) {
  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    const json = await res.json().catch(() => null)
    if (json) {
      for (const stage of json.stages || []) onEvent({ type: 'stage', stage })
      onEvent(json.ok
        ? { type: 'result', ok: true, tailored: json.tailored }
        : { type: 'result', ok: false, reason: json.reason })
    }
    return
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line) {
        try { onEvent(JSON.parse(line)) } catch (_) { /* skip malformed line */ }
      }
      newline = buffer.indexOf('\n')
    }
  }
  const tail = buffer.trim()
  if (tail) {
    try { onEvent(JSON.parse(tail)) } catch (_) { /* ignore */ }
  }
}

export function useTailoredCv() {
  // Generated docs by jobId (metadata + pdfBase64).
  const [docs, setDocs] = useState({})
  // Overlay: { open, items: [{ jobId, title, company, stage, status }] }
  const [overlay, setOverlay] = useState({ open: false, items: [] })
  // Preview modal: the doc currently displayed.
  const [preview, setPreview] = useState(null)
  // "No CV uploaded" inline prompt target job (never an error).
  const [missingCvJob, setMissingCvJob] = useState(null)
  // Requirements notice: { job, warning, resume: fn }
  const [requirementNotice, setRequirementNotice] = useState(null)
  const [dismissed, setDismissed] = useState(() => readDismissed())
  const inFlight = useRef(new Map())

  useEffect(() => { setDismissed(readDismissed()) }, [])

  const isNoCv = useCallback((profile) => {
    if (!profile) return false
    return !String(profile.cvText || '').trim() && !String(profile.cvSummary || '').trim()
  }, [])

  const setOverlayStage = useCallback((jobId, stage, status) => {
    setOverlay((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.jobId === jobId ? { ...item, stage, ...(status ? { status } : {}) } : item,
      ),
    }))
  }, [])

  /**
   * Generate (or return the cached) tailored CV for one job.
   *
   * @param {object} job job card / application shape (id|jobId, title, company, description, url)
   * @param {object} opts { regenerate?: boolean, profile?: object, openModal?: boolean }
   */
  const generate = useCallback(async (job, opts = {}) => {
    const jobId = String(job?.id || job?.jobId || '').trim()
    if (!jobId) return null

    // Cache-first: a re-render / revisit NEVER regenerates.
    if (!opts.regenerate && docs[jobId]) {
      if (opts.openModal) setPreview(docs[jobId])
      return docs[jobId]
    }

    const flightKey = `${jobId}:${opts.regenerate ? 'regen' : 'gen'}`
    const existing = inFlight.current.get(flightKey)
    if (existing) {
      const doc = await existing
      if (doc && opts.openModal) setPreview(doc)
      return doc
    }

    const run = (async () => {
      setOverlay({
        open: true,
        items: [{
          jobId,
          title: job.title || '',
          company: job.company || '',
          stage: 'reading',
          status: 'running',
        }],
      })

      try {
        const res = await fetch('/api/tailored-cv', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/x-ndjson',
          },
          body: JSON.stringify({
            regenerate: opts.regenerate === true,
            job: {
              id: jobId,
              title: job.title,
              company: job.company,
              location: job.location,
              description: job.description,
              url: job.url || job.jobUrl,
              source: job.source,
              externalId: job.externalId,
            },
          }),
        })

        if (res.status === 401) {
          setOverlay((prev) => ({
            ...prev,
            items: prev.items.map((i) => ({ ...i, status: 'error' })),
          }))
          return null
        }

        let finalDoc = null
        let failureReason = null
        await consumeNdjson(res, (event) => {
          if (event.type === 'stage') setOverlayStage(jobId, event.stage)
          if (event.type === 'result') {
            if (event.ok && event.tailored) {
              finalDoc = event.tailored
              setOverlayStage(jobId, 'ready', 'done')
            } else {
              failureReason = event.reason || 'failed'
              setOverlayStage(jobId, event.stage || 'ready', 'error')
            }
          }
        })

        if (finalDoc) {
          setDocs((prev) => ({ ...prev, [jobId]: finalDoc }))
          if (opts.openModal) setPreview(finalDoc)
          setTimeout(() => setOverlay({ open: false, items: [] }), 900)
          return finalDoc
        }

        setTimeout(() => setOverlay({ open: false, items: [] }), 400)
        if (failureReason === 'no_cv') {
          setMissingCvJob(job)
          return null
        }
        return null
      } catch (err) {
        console.error('[tailored-cv] generation failed', err)
        setOverlay((prev) => ({
          ...prev,
          items: prev.items.map((i) => ({ ...i, status: 'error' })),
        }))
        setTimeout(() => setOverlay({ open: false, items: [] }), 600)
        return null
      }
    })()

    inFlight.current.set(flightKey, run)
    run.finally(() => inFlight.current.delete(flightKey))
    const doc = await run
    if (doc && opts.openModal) setPreview(doc)
    return doc
  }, [docs, setOverlayStage])

  /** Load a cached CV (no generation) and open the preview modal. */
  const openPreview = useCallback(async (job) => {
    const jobId = String(job?.id || job?.jobId || '').trim()
    if (!jobId) return null
    if (docs[jobId]) {
      setPreview(docs[jobId])
      return docs[jobId]
    }
    try {
      const res = await fetch(`/api/tailored-cv?jobId=${encodeURIComponent(jobId)}`)
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.ok && json.tailored) {
        setDocs((prev) => ({ ...prev, [jobId]: json.tailored }))
        setPreview(json.tailored)
        return json.tailored
      }
    } catch (err) {
      console.error('[tailored-cv] preview load failed', err)
    }
    return null
  }, [docs])

  const regenerate = useCallback((doc) => {
    if (!doc) return null
    return generate(
      { id: doc.jobId, title: doc.jobTitle, company: doc.jobCompany },
      { regenerate: true, openModal: true },
    )
  }, [generate])

  const closePreview = useCallback(() => setPreview(null), [])
  const closeOverlay = useCallback(() => setOverlay({ open: false, items: [] }), [])

  /** Does this job carry a generated tailored CV? */
  const hasTailored = useCallback((jobId) => Boolean(docs[String(jobId)]), [docs])

  /**
   * Post the tailored PDF to the extension content script so "Gå till
   * ansökningen" auto-attaches it. Fire-and-forget: the content script
   * owns retries, the manual-download fallback and the success/failure
   * logging.
   */
  const attachToExtension = useCallback((doc) => {
    if (!doc?.pdfBase64 || typeof window === 'undefined') return false
    try {
      window.postMessage({
        type: 'JOBBPILOTEN_ATTACH_CV',
        payload: {
          jobId: doc.jobId,
          fileName: `${(doc.jobCompany || 'cv').toString().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cv'}.pdf`,
          mimeType: 'application/pdf',
          jobUrl: doc.jobUrl || '',
          baseUrl: window.location.origin,
          downloadUrl: `${window.location.origin}/api/tailored-cv/pdf?jobId=${encodeURIComponent(doc.jobId)}`,
          base64: doc.pdfBase64,
        },
      }, window.location.origin)
      return true
    } catch (_) {
      return false
    }
  }, [])

  /**
   * Gate for the non-blocking "requirements not met" notice.
   *
   * Returns true when the caller should continue immediately (no warning
   * or already dismissed) and false when the notice was opened instead.
   * `onApply` runs when the user presses "Ansök ändå".
   */
  const guardRequirements = useCallback((job, profile, onApply) => {
    const jobId = String(job?.id || '')
    if (!jobId) return true
    // No CV uploaded → the upload prompt (Part 1) takes precedence and
    // the notice is never shown: we cannot judge a match we cannot read.
    if (isNoCv(profile)) return true
    if (dismissed.has(jobId)) return true
    const warning = evaluateRequirementMatch({ job, profile })
    if (!warning) return true
    setRequirementNotice({ job, warning, onApply })
    return false
  }, [dismissed, isNoCv])

  const dismissRequirementNotice = useCallback((jobId) => {
    setRequirementNotice(null)
    if (!jobId) return
    setDismissed((prev) => {
      const next = new Set(prev)
      next.add(String(jobId))
      writeDismissed(next)
      return next
    })
  }, [])

  const applyAnyway = useCallback(() => {
    const notice = requirementNotice
    setRequirementNotice(null)
    if (notice?.job?.id) {
      setDismissed((prev) => {
        const next = new Set(prev)
        next.add(String(notice.job.id))
        writeDismissed(next)
        return next
      })
    }
    if (typeof notice?.onApply === 'function') notice.onApply()
  }, [requirementNotice])

  const clearMissingCv = useCallback(() => setMissingCvJob(null), [])

  return useMemo(() => ({
    docs,
    overlay,
    preview,
    missingCvJob,
    requirementNotice,
    generate,
    openPreview,
    regenerate,
    closePreview,
    closeOverlay,
    hasTailored,
    attachToExtension,
    guardRequirements,
    dismissRequirementNotice,
    applyAnyway,
    clearMissingCv,
  }), [
    docs, overlay, preview, missingCvJob, requirementNotice,
    generate, openPreview, regenerate, closePreview, closeOverlay,
    hasTailored, attachToExtension, guardRequirements,
    dismissRequirementNotice, applyAnyway, clearMissingCv,
  ])
}
