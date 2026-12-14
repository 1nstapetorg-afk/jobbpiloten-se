'use client'

// components/TailoredCvOverlay.jsx
//
// Full-screen, NON-BLOCKING generation overlay for "Skräddarsytt CV".
//
// • Every step maps to a REAL pipeline stage streamed from
//   POST /api/tailored-cv — reading → matching → tailoring → rendering
//   → ready. No stage is faked with a timer (see hooks/useTailoredCv).
// • Aviation motif in the app's existing avatar language: a ringed
//   circular badge with the ✈ plane glyph and a dashed flight path,
//   not a new illustration style.
// • pointer-events-none on the backdrop: the overlay is visual only, so
//   the rest of the dashboard stays usable while the CV renders. Only
//   the card itself (and its close button) takes pointer events.
// • prefers-reduced-motion: every animation is behind
//   `motion-reduce:animate-none`, and the plane sits still for those
//   users.
// • Mobile: card is `w-[min(92vw,28rem)]`, the step list wraps, and the
//   backdrop never forces horizontal scroll.

import { Plane, Check, Loader2 } from 'lucide-react'
import { useI18n } from '@/components/LanguageProvider'

const STAGES = ['reading', 'matching', 'tailoring', 'rendering', 'ready']

const STAGE_LABEL_KEY = {
  reading: 'tailoredCv.stageReading',
  matching: 'tailoredCv.stageMatching',
  tailoring: 'tailoredCv.stageTailoring',
  rendering: 'tailoredCv.stageRendering',
  ready: 'tailoredCv.stageReady',
}

export default function TailoredCvOverlay({ overlay, onClose }) {
  const { t } = useI18n()
  if (!overlay?.open) return null
  const item = overlay.items?.[0]
  if (!item) return null

  const currentIndex = Math.max(0, STAGES.indexOf(item.stage))
  const failed = item.status === 'error'
  const done = item.status === 'done'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px] pointer-events-none motion-reduce:backdrop-blur-none"
      data-testid="cv-generation-overlay"
      role="status"
      aria-live="polite"
    >
      <div className="pointer-events-auto w-[min(92vw,28rem)] rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/20 p-5 sm:p-6">
        {/* Aviation header — same ringed-circle avatar language as the
            profile avatar, with the ✈ plane as the "pilot". */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-indigo-800 text-white shadow-lg shadow-indigo-900/25">
            <Plane
              className={`h-6 w-6 ${failed ? '' : 'animate-cv-flight motion-reduce:animate-none'}`}
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">
              {t('tailoredCv.overlayTitle')}
            </div>
            <div className="truncate text-xs text-slate-500">
              {item.company ? `${item.company} — ` : ''}{item.title || t('tailoredCv.overlaySubtitle')}
            </div>
          </div>
        </div>

        {/* Pre-flight checklist. Each row is a real pipeline stage. */}
        <ol className="mt-5 space-y-2" data-testid="cv-generation-stages">
          {STAGES.map((stage, index) => {
            const isCurrent = index === currentIndex && !done
            const isComplete = done || index < currentIndex
            return (
              <li
                key={stage}
                data-testid={`cv-stage-${stage}`}
                data-state={isComplete ? 'done' : isCurrent ? 'active' : 'pending'}
                className="flex items-center gap-2.5 text-sm"
              >
                <span
                  className={
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ' +
                    (isComplete
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : isCurrent
                        ? 'border-indigo-500 text-indigo-600'
                        : 'border-slate-300 text-slate-300')
                  }
                  aria-hidden="true"
                >
                  {isComplete
                    ? <Check className="h-3 w-3" />
                    : isCurrent
                      ? <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />
                      : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                </span>
                <span className={isComplete || isCurrent ? 'text-slate-800' : 'text-slate-400'}>
                  {t(STAGE_LABEL_KEY[stage])}
                </span>
              </li>
            )
          })}
        </ol>

        <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
          {t('tailoredCv.overlayNote')}
        </p>

        {(failed || done) && (
          <button
            type="button"
            onClick={onClose}
            data-testid="cv-overlay-close"
            className="mt-4 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {t('tailoredCv.close')}
          </button>
        )}
      </div>
    </div>
  )
}
