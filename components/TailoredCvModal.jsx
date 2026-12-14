'use client'

// components/TailoredCvModal.jsx
//
// Preview for one job's tailored CV:
//   • the CV itself, rendered in the same visual template the PDF uses
//     (name / contact / titled sections / skills)
//   • "Vad som ändrats" — translated change codes + the honesty gate's
//     removed claims ("Borttaget: …")
//   • "Krav du inte uppfyller" — neutral list, never a scolding
//   • Download PDF (the stored bytes) + Regenerera (explicit cache bust)
//
// Reuses the shared Radix Dialog (components/ui/dialog.jsx): focus trap,
// Esc close and keyboard support come from Radix; the dialog is
// scrollable at mobile widths.

import { Download, RefreshCw, FileText, AlertCircle, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/components/LanguageProvider'

const CHANGE_KEY = {
  summary_rewritten: 'tailoredCv.changeSummaryRewritten',
  skills_emphasized: 'tailoredCv.changeSkillsEmphasized',
  sections_reordered: 'tailoredCv.changeSectionsReordered',
  requirements_noted: 'tailoredCv.changeRequirementsNoted',
}

export default function TailoredCvModal({
  doc,
  profileName,
  onClose,
  onRegenerate,
  regenerating = false,
}) {
  const { t } = useI18n()
  const open = Boolean(doc)
  const cv = doc?.cv || {}
  const changes = Array.isArray(cv.changes) ? cv.changes : []
  const dropped = Array.isArray(doc?.droppedClaims) ? doc.droppedClaims : []
  const unmet = Array.isArray(cv.unmetRequirements) ? cv.unmetRequirements : []

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose?.() }}>
      <DialogContent
        className="max-w-2xl max-h-[85vh] overflow-y-auto break-words"
        data-testid="tailored-cv-modal"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-indigo-600" />
            {t('tailoredCv.modalTitle')}
          </DialogTitle>
          <DialogDescription>
            {doc?.jobCompany ? `${doc.jobCompany} — ` : ''}{doc?.jobTitle || ''}
          </DialogDescription>
        </DialogHeader>

        {doc && (
          <div className="space-y-5">
            {/* ---- CV preview, same template language as the PDF ---- */}
            <div
              className="rounded-lg border border-slate-200 bg-white p-5 text-slate-800 min-w-0 break-words [overflow-wrap:anywhere]"
              data-testid="tailored-cv-preview"
            >
              <div className="text-xl font-bold text-slate-900">
                {profileName || t('tailoredCv.candidateFallback')}
              </div>
              {cv.headline && (
                <div className="text-sm text-slate-600">{cv.headline}</div>
              )}
              <div className="my-3 h-px bg-slate-200" />
              {cv.summary && (
                <p className="text-sm leading-relaxed text-slate-700">{cv.summary}</p>
              )}
              {cv.sections?.map((section, index) => (
                <div key={`${section.title}-${index}`} className="mt-4">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {section.title}
                  </h5>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-slate-700">
                    {section.items.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {cv.skills?.length > 0 && (
                <div className="mt-4">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t('tailoredCv.skillsTitle')}
                  </h5>
                  <p className="mt-1 text-sm text-slate-700">{cv.skills.join(' · ')}</p>
                </div>
              )}
            </div>

            {/* ---- What changed ---- */}
            <div data-testid="tailored-cv-changes">
              <h4 className="text-sm font-semibold text-slate-700">{t('tailoredCv.changesTitle')}</h4>
              <ul className="mt-1.5 space-y-1 text-sm text-slate-600">
                {changes.length === 0 && <li>{t('tailoredCv.noChanges')}</li>}
                {changes.map((change, index) => (
                  <li key={`${change.code}-${index}`}>
                    • {t(CHANGE_KEY[change.code] || 'tailoredCv.changeSectionsReordered')}
                    {change.detail ? `: ${change.detail}` : ''}
                  </li>
                ))}
              </ul>
              {dropped.length > 0 && (
                <p className="mt-2 text-xs text-amber-700" data-testid="tailored-cv-dropped">
                  {t('tailoredCv.droppedPrefix')}{' '}
                  {Array.from(new Set(dropped.map((d) => d.claim))).join(', ')}
                </p>
              )}
            </div>

            {/* ---- Requirements the CV does not meet (neutral) ---- */}
            {unmet.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3" data-testid="tailored-cv-unmet">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-900">
                  <AlertCircle className="h-4 w-4" />
                  {t('tailoredCv.unmetTitle')}
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-amber-800">
                  {unmet.map((req, index) => <li key={index}>{req}</li>)}
                </ul>
                <p className="mt-1.5 text-[11px] text-amber-800">{t('tailoredCv.unmetNote')}</p>
              </div>
            )}

            {/* ---- Actions ---- */}
            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <a
                href={`/api/tailored-cv/pdf?jobId=${encodeURIComponent(doc.jobId)}`}
                download
                data-testid="tailored-cv-download"
                className="inline-flex h-10 flex-1 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                <Download className="mr-2 h-4 w-4" /> {t('tailoredCv.download')}
              </a>
              <Button
                type="button"
                variant="outline"
                onClick={() => onRegenerate?.(doc)}
                disabled={regenerating}
                data-testid="tailored-cv-regenerate"
                className="h-10 flex-1"
              >
                {regenerating
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('tailoredCv.regenerating')}</>
                  : <><RefreshCw className="mr-2 h-4 w-4" /> {t('tailoredCv.regenerate')}</>}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
