'use client'

// components/RequirementNoticeModal.jsx
//
// Non-blocking "requirements not met" notice (product spec, Part 4).
//
// Shows at most ONCE per jobId (dismissal is persisted by
// hooks/useTailoredCv). Only HARD requirements from the ad are
// considered — lib/hard-requirements.js separates "Krav" from
// "Meriterande", so a nice-to-have gap never triggers the notice.
//
// Copy is honest and respectful: the CV does not appear to meet the
// listed requirements, motivation can still outweigh them, but the
// chances are lower. Two actions only — "Ansök ändå" (continues exactly
// like a normal apply) and "Stäng". No guilt, no blocker, no emoji.
// Radix Dialog provides the focus trap, Esc close and keyboard support.

import { Info } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/components/LanguageProvider'

export default function RequirementNoticeModal({ notice, onApplyAnyway, onDismiss }) {
  const { t } = useI18n()
  const open = Boolean(notice)

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss?.() }}>
      <DialogContent className="max-w-lg" data-testid="requirement-notice">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Info className="h-5 w-5 text-amber-600" />
            {t('requirementNotice.title')}
          </DialogTitle>
          <DialogDescription>
            {notice?.job?.company ? `${notice.job.company} — ` : ''}{notice?.job?.title || ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm text-slate-700">
          <p>{t('requirementNotice.body')}</p>
          {notice?.warning?.hardRequirements?.length > 0 && (
            <ul className="list-disc space-y-0.5 rounded-md border border-slate-200 bg-slate-50 p-3 pl-7 text-xs text-slate-600">
              {notice.warning.hardRequirements.slice(0, 6).map((req, index) => (
                <li key={index}>{req}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            onClick={() => onApplyAnyway?.()}
            data-testid="requirement-apply-anyway"
            className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {t('requirementNotice.applyAnyway')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onDismiss?.()}
            data-testid="requirement-dismiss"
            className="flex-1"
          >
            {t('requirementNotice.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
