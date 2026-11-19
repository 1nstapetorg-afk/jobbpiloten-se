'use client'

import { useState, useCallback, useEffect, useRef, memo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useUser } from '@/hooks/useAuth'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ChevronRight, ChevronLeft, Check, Loader2, Sparkles } from 'lucide-react'
import ErrorBoundary from '@/components/ErrorBoundary'
import CVFileUpload from '@/components/CVFileUpload'
import IndustryFieldsForm from '@/components/IndustryFieldsForm'
import Confetti from '@/components/Confetti'
import { toast } from 'sonner'
import { trackPlausible } from '@/lib/analytics'
import { setDemoSessionCookie, hasDemoSessionCookie } from '@/lib/auth-cookie'
// 2026-08-03 (Round-81/83) — industry taxonomy. INDUSTRIES feeds the
// onboarding dropdown; structuredFieldsFor() + industryFieldsToBooleans()
// drive the industry-specific question form (Round-83 complete schema:
// selects / multiselects / text + url) and the dual-write onto the
// legacy flat booleans (INDUSTRY_BOOLEAN_KEYS) the extension reads.
// See lib/field-taxonomy.js (single source of truth).
import { INDUSTRIES, INDUSTRY_BOOLEAN_KEYS, structuredFieldsFor, industryFieldsToBooleans } from '@/lib/field-taxonomy'
import { useT } from '@/components/LanguageProvider'
import LanguageSwitcher from '@/components/LanguageSwitcher'
// Round-84 — structuredFieldsFor is now used by the shared
// IndustryFieldsForm component; keep the import for hasStructuredAnswer
// validation below.

// Onboarding step labels — kept above the component so they can be referenced
// by tests (e.g. tests/e2e/onboarding.spec.js) without unmounting the wizard.
const STEPS = ['Karriärinfo', 'Personuppgifter', 'Preferenser', 'Granska']


// Onboarding form-state keys vs. canonical profile keys used everywhere
// else (api/[[...path]]/route.js POST /api/profile wants `fullName`,
// `linkedin`, `jobTitles`, etc.). We collect user-friendly fields with
// their own internal names so the UI is self-contained, then normalize
// into the canonical shape right before POST so the database stores
// the keys /settings + /dashboard + the cover-letter prompt all expect.
// Solves Bug #2: empty dashboards, empty AI-letters, empty Aktivitetsrapport.
const EXPERIENCE_MAP = {
  entry: 'Junior',
  mid: 'Medior',
  senior: 'Senior',
  Junior: 'Junior',
  Medior: 'Medior',
  Senior: 'Senior',
}

const EMPLOYMENT_TYPE_MAP = {
  'full-time': 'heltid',
  'part-time': 'deltid',
  contract: 'konsult',
  heltid: 'heltid',
  deltid: 'deltid',
  konsult: 'konsult',
  praktik: 'praktik',
  tillsvidare: 'tillsvidare',
  visstid: 'visstid',
}

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: 'full-time', label: 'Heltid' },
  { value: 'part-time', label: 'Deltid' },
  { value: 'contract', label: 'Konsult' },
  { value: 'praktik', label: 'Praktik' },
  { value: 'tillsvidare', label: 'Tillsvidare' },
  { value: 'visstid', label: 'Visstid' },
]

const WORK_PREFERENCE_MAP = {
  remote: 'remote',
  hybrid: 'hybrid',
  onsite: 'onsite',
  remote_legacy: 'remote',
}

/** Split a comma-separated string into a clean string array. Mirrors the
 *  helper in app/settings/page.js (kept duplicated to avoid coupling the
 *  onboarding client bundle to a server-side helper module). */
function splitCsv(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Pull the best email we can from a Clerk-or-demo `user` object.
 *  Clerk v5+ exposes `primaryEmailAddress.{emailAddress}` and an array
 *  of `emailAddresses`. Demo mode may store a flat `{email}` or be
 *  entirely empty — in which case we return an empty string and the
 *  dashboard fallback chain takes over. */
function readUserEmail(user) {
  if (!user) return ''
  return (
    user.primaryEmailAddress?.emailAddress ||
    user.emailAddresses?.[0]?.emailAddress ||
    user.email ||
    ''
  )
}

/** Compose a full name from a Clerk-or-demo `user`. Falls back to
 *  `user.fullName`, then to `firstName + lastName`, then to `''`. */
function readUserFullName(user) {
  if (!user) return ''
  if (user.fullName) return user.fullName
  const fn = (user.firstName || '').trim()
  const ln = (user.lastName || '').trim()
  const joined = [fn, ln].filter(Boolean).join(' ').trim()
  return joined || ''
}

/** Read the user's phone number from a Clerk-or-demo `user`. Clerk may
 *  expose a `phoneNumbers[0].phoneNumber`, demo mode might just store a
 *  flat `user.phone`. Returns `''` if no phone is available. */
function readUserPhone(user) {
  if (!user) return ''
  return (
    (Array.isArray(user.phoneNumbers) && user.phoneNumbers[0]?.phoneNumber) ||
    user.phone ||
    user.primaryPhoneNumber?.phoneNumber ||
    ''
  )
}

/** Map onboarding form state into the canonical API body. All keys
 *  here MUST be the names /api/profile's POST handler writes via $set.
 *  Aliases on the server side (see app/api/[[...path]]/route.js) catch
 *  the legacy raw fields if a caller skips this normalisation, but for
 *  the happy path we send canonical names from the very first request.
 *
 *  `user` (Clerk or demo) is passed in so that `fullName` and `email`
 *  fall back into the document if the form fields are empty — this is
 *  Bug #4 fix: hardcoding `email: ''` meant the AI cover-letter modal
 *  never had an e-postadress to display even though Clerk already
 *  knows the user's primary email. */
function buildApiBody(form, user) {
  const clerkEmail = readUserEmail(user)
  const clerkFullName = readUserFullName(user)
  return {
    fullName: form.name || clerkFullName || '',
    email: clerkEmail,
    phone: form.phone || '',
    personalNumber: form.personalNumber || '',
    address: form.address || '',
    linkedin: form.linkedInUrl || '',
    jobTitles: splitCsv(form.desiredTitles),
    locations: splitCsv(form.locations),
    salaryMin: form.salaryMin ? Number(form.salaryMin) : null,
    experience: EXPERIENCE_MAP[form.experienceLevel] || '',
    workPreference: WORK_PREFERENCE_MAP[form.workPreference] || form.workPreference || '',
    // Issue 2 (2026-07-10): employmentType is now a multi-select
    // array. The onboarding form keeps the raw user keys
    // (`'full-time'`, `'part-time'`, …) in `formData.employmentTypes`
    // and maps each one through EMPLOYMENT_TYPE_MAP to the
    // canonical slugs the rest of the app stores in MongoDB. The
    // legacy `formData.employmentType` (string) is still accepted
    // here for backwards compat — a future migration to drop the
    // legacy key can happen in one place without breaking the
    // wizard.
    employmentType: (Array.isArray(form.employmentTypes) ? form.employmentTypes : [])
      .map((t) => EMPLOYMENT_TYPE_MAP[t] || t)
      .filter(Boolean),
    industriesToAvoid: Array.isArray(form.avoidedIndustries) ? form.avoidedIndustries : [],
    // 2026-08-03 (Round-81/83) — industry taxonomy. `industry` is sent
    // verbatim (the server validates it against the 9 canonical ids);
    // `industryFields` carries the complete structured answers (nested
    // per field id) which the server sanitizes against the taxonomy.
    // Round-83 dual-write: the structured answers ALSO map onto the
    // legacy flat booleans where a 1:1 mapping exists, so the
    // pre-Round-83 extension fill + tests stay green (unanswered keys
    // -> false -> the extension leaves the field untouched). Iterate
    // the DERIVED booleans (industryFieldsToBooleans) rather than
    // INDUSTRY_BOOLEAN_KEYS so the three mapped keys missing from that
    // registry (hasForkliftLicense, hasDriversLicense,
    // hasCustomerExperience) are emitted too — the registry only lists
    // the Round-81 toggle booleans while STRUCTURED_TO_BOOLEAN maps
    // every structured answer. False-only (unanswered) keys are
    // dropped so a partial answer set never force-overwrites a
    // previously saved true back to false.
    industry: form.industry || '',
    industryFields: form.industry ? (form.industryFields || {}) : {},
    ...Object.fromEntries(
      Object.entries(industryFieldsToBooleans(form.industry, form.industryFields || {}))
        .map(([k, v]) => [k, Boolean(v) === true]),
    ),
  }
}

// NOTE: a `mergeProfileWithUser` helper used to live here but was dead code
// (it was added speculatively as a future hook). The dashboard has its own
// dedicated copy in app/dashboard/page.js (`mergeProfileWithUser` + its
// `readClerk*` helpers) — that is the live path used by the AI cover-letter
// modal. If the wizard ever needs to surface a merged `name + email` row
// in a future onboarding step, prefer hoisting both copies into a shared
// `lib/clerk-profile.js` rather than reintroducing this duplicate.

export default function OnboardingPage() {
  const t = useT()
  const router = useRouter()
  const { user } = useUser()
  const [step, setStep] = useState(0)
  // Round-94: confetti trigger — flips true on a successful "Slutför"
  // and renders the brief burst (components/Confetti.jsx).
  const [celebrate, setCelebrate] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Round-46 / Bug 1 followup: AI email preview state. The user
  // can generate a preview of what their AI-written email body
  // looks like during onboarding's Granska step — wired via
  // /api/email-preview (POST). Surfaced as a "Förhandsvisa AI-mejl"
  // button under the summary card; on success the body displays
  // in a code-preview block + the cvShortWarning chip surfaces
  // when applicable.
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false)
  const [previewBody, setPreviewBody] = useState('')
  const [previewCvShortWarning, setPreviewCvShortWarning] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [formData, setFormData] = useState({
    desiredTitles: '',
    experienceLevel: '',
    locations: '',
    salaryMin: '',
    salaryMax: '',
    name: '',
    personalNumber: '',
    address: '',
    phone: '',
    linkedInUrl: '',
    portfolioUrl: '',
    workPreference: '',
    // Issue 2 (2026-07-10): was a single string, now an array of
    // user-facing keys (`'full-time'`, `'part-time'`, …). The
    // `buildApiBody` helper maps each one to the canonical slugs
    // the rest of the app expects before POSTing to /api/profile.
    employmentTypes: [],
    avoidedIndustries: [],
    // 2026-08-03 (Round-81/83) — industry taxonomy. `industry` is one
    // of the 9 canonical ids; `industryFields` holds the complete
    // structured answers keyed by schema field id (select value as
    // string, multiselect as array, text/url as string). Missing =
    // unanswered (validation blocks Next for required fields).
    industry: '',
    industryFields: {},
  })

  const progress = ((step + 1) / STEPS.length) * 100

  const updateField = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  const setIndustryAnswer = (key, value) => {
    setFormData(prev => ({
      ...prev,
      industryFields: { ...(prev.industryFields || {}), [key]: value },
    }))
  }

  // Round-83 — multiselect toggle (checkbox chips). Stores the
  // selected subset as an array under the field id.
  const toggleIndustryMulti = (key, opt) => {
    setFormData(prev => {
      const cur = Array.isArray(prev.industryFields?.[key]) ? prev.industryFields[key] : []
      const next = cur.includes(opt)
        ? cur.filter((x) => x !== opt)
        : [...cur, opt]
      return { ...prev, industryFields: { ...(prev.industryFields || {}), [key]: next } }
    })
  }

  // 2026-08-03 (Round-81) — per-step validation.
  //   • Step 0: universal career fields + industry fields REQUIRED only
  //     when an industry has been selected (the required structured
  //     fields must be answered before moving on).
  //   • Step 1: universal personal fields — full name is required
  //     (Clerk's fullName is used as a fallback in buildApiBody, but a
  //     user who types nothing would end up with a name-less profile).
  const hasStructuredAnswer = (f, val) => {
    if (f.type === 'multiselect') return Array.isArray(val) && val.length > 0
    return typeof val === 'string' && val.trim().length > 0
  }
  const handleNext = () => {
    if (step === 0 && formData.industry) {
      const missing = structuredFieldsFor(formData.industry).filter(
        (f) => f.required && !hasStructuredAnswer(f, formData.industryFields?.[f.id]),
      )
      if (missing.length > 0) {
        toast.error(t('onboarding.errIndustry'))
        return
      }
    }
    if (step === 1 && !String(formData.name || '').trim() && !readUserFullName(user)) {
      toast.error(t('onboarding.errName'))
      return
    }
    if (step < STEPS.length - 1) {
      setStep(step + 1)
    } else {
      // Last step — submit profile
      handleSubmit()
    }
  }

  const handleSubmit = async () => {
    setIsSubmitting(true)
    try {
      // Ensure demo cookie is set for auth. Centralised helper so
      // the TTL, SameSite, and conditional Secure flag stay in lock-
      // step with the sign-in page and the `DemoAuthProvider`
      // bootstrap. The `hasDemoSessionCookie()` check is cheap
      // (single substring scan on the cookie header) so it's fine
      // to call on every onboarding submit.
      if (!hasDemoSessionCookie()) {
        setDemoSessionCookie('demo-user-001')
      }

      const apiBody = buildApiBody(formData, user)

      const res = await fetch('/api/profile', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(apiBody),
      })

      // Round-86 / Bug 2 — pre-fix this was a bare `await res.json()`:
      // when the server died mid-request (Mongo outage, dev-server
      // restart) the response body was empty and res.json() threw
      // "Failed to execute 'json' on 'Response': Unexpected end of JSON
      // input", which leaked as the raw English toast. Parsing
      // defensively turns an empty/HTML body into `{}` so the user gets
      // the Swedish fallback copy below instead.
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        // Round-86 / Bug 2: throw WITHOUT re-prefixing so the catch's
        // `'Kunde inte spara profilen: ' + err.message` doesn't produce
        // the redundant double-message toast ("...: Kunde inte spara
        // profilen: ..."). data.error comes from the server's JSON body
        // (e.g. the friendly DB_UNAVAILABLE 503 message). String()
        // guard keeps a malformed non-string `error` from rendering
        // "[object Object]" in the toast.
        throw new Error(typeof data.error === 'string' ? data.error : t('onboarding.errRetry'))
      }

      // Success — small Sonner confirmation then redirect. Pairs with the
      // toast.error below so both branches use the same channel; the
      // previous browser `alert()` was jarring and inconsistent with the
      // rest of the app.
      // Round-89 — Plausible funnel events. 'sign_up' fires once per
      // browser (localStorage gate): onboarding completion IS the
      // sign-up completion in this app (Clerk redirects new accounts
      // here), so firing it on every profile save would over-count
      // returning users re-running the wizard. 'onboarding_complete'
      // fires every time the wizard finishes.
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('jobbpiloten_signup_fired')) {
        localStorage.setItem('jobbpiloten_signup_fired', '1')
        trackPlausible('sign_up')
      }
      trackPlausible('onboarding_complete')
      toast.success(t('onboarding.saveSuccess'))
      // Round-94: brief confetti burst celebrates the completed profile
      // while the redirect to the dashboard is in flight.
      setCelebrate(true)
      router.push('/dashboard')
    } catch (err) {
      toast.error(t('onboarding.saveFailed', { msg: err.message }))
      setIsSubmitting(false)
    }
  }

  const handleBack = () => {
    if (step > 0) setStep(step - 1)
  }

  /**
   * Round-46 / Bug 1 followup — fire-and-display handler for the
   * "Förhandsvisa AI-mejl" button on the Granska step. Hits
   * /api/email-preview with empty jobTitle/company (the user is
   * previewing against their profile only — they haven't picked
   * a specific job yet during onboarding). The endpoint shares
   * the same lib/groq.js generateEmailBody() prompt as the Chrome
   * extension's compose panel, so what the user sees here is
   * semantically the same body shape they'll see later.
   *
   * Visible feedback: a loading state replaces the button label
   * ("Genererar…") + the preview area shows a "Genererar AI-utkast…"
   * placeholder. On success, the body renders in a read-only
   * code block. The cvShortWarning chip surfaces inline when the
   * CV is < 500 chars (per Round-46 / Bug 1 spec).
   *
   * Error path: surfaces a Swedish error toast — the user keeps
   * their draft intact (no data loss). The button re-enables so a
   * transient rate-limit / network blip can be retried.
   */
  const handlePreviewEmail = async () => {
    if (isGeneratingPreview) return
    setIsGeneratingPreview(true)
    setPreviewError('')
    setPreviewBody('')
    setPreviewCvShortWarning(false)
    try {
      // 2026-08-02 (issue fix): /api/email-preview looks the user's
      // profile up by clerkId and 404s with "Profil hittades inte —
      // slutför /onboarding först." when it can't find a profile with
      // a name + email. On the Granska step the profile is ONLY
      // persisted when "Slutför" is clicked, so previewing before
      // saving always hit that 404 — even for users who had completed
      // onboarding previously (a fresh session re-runs the wizard).
      // Fix: persist the current form first (identical payload to
      // handleSubmit), then preview. The later "Slutför" click
      // re-submits the same upsert, so this is idempotent.
      if (!hasDemoSessionCookie()) {
        setDemoSessionCookie('demo-user-001')
      }
      const apiBody = buildApiBody(formData, user)
      const saveRes = await fetch('/api/profile', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(apiBody),
      })
      if (!saveRes.ok) {
        const saveData = await saveRes.json().catch(() => ({}))
        setPreviewError((saveData && saveData.error) || `Kunde inte spara profilen (${saveRes.status})`)
        return
      }

      const res = await fetch('/api/email-preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobTitle: formData.desiredTitles || '',
          company: '',
          lang: 'sv',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setPreviewError((data && data.error) || `Servern returnerade ${res.status}`)
        return
      }
      setPreviewBody(data.body || '')
      setPreviewCvShortWarning(!!data.cvShortWarning)
    } catch (e) {
      setPreviewError(t('onboarding.errServer'))
    } finally {
      setIsGeneratingPreview(false)
    }
  }

  // Round-94 (performance): the preview panel is memoized, so the
  // onGenerate callback must be STABLE across renders (a fresh closure
  // every keystroke would defeat the memo). A ref always points at the
  // latest handlePreviewEmail; the memoized panel calls the ref.
  const previewHandlerRef = useRef(handlePreviewEmail)
  useEffect(() => { previewHandlerRef.current = handlePreviewEmail })
  const onGeneratePreview = useCallback(() => { previewHandlerRef.current() }, [])

  const renderStep = () => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-4">
            <div>
              <Label>{t('onboarding.jobTitles')}</Label>
              <Input placeholder={t('onboarding.jobTitlesPh')} value={formData.desiredTitles} onChange={(e) => updateField('desiredTitles', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.experience')}</Label>
              <Select onValueChange={(v) => updateField('experienceLevel', v)} value={formData.experienceLevel}>
                <SelectTrigger><SelectValue placeholder={t('onboarding.chooseLevel')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="entry">{t('onboarding.junior')}</SelectItem>
                  <SelectItem value="mid">{t('onboarding.mid')}</SelectItem>
                  <SelectItem value="senior">{t('onboarding.senior')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {/* 2026-08-03 (Round-81) — industry taxonomy. The dropdown
                gates the industry-specific questions below (and, via
                buildApiBody, the `industry` profile field the extension
                reads to surface relevant fields). */}
            <div>
              <Label>{t('onboarding.industry')}</Label>
              <Select
                value={formData.industry}
                onValueChange={(v) => {
                  // Round-84 — wipe stale structured answers on industry
                  // change (mirrors the settings page's
                  // handleIndustryChange). Shared-key answers (e.g.
                  // shift_work exists in lager/restaurang/industri) must
                  // never leak from the previous industry into the new
                  // one's question set — the server's stale-wipe guard
                  // only covers profile-update patches that change the
                  // industry WITHOUT carrying industryFields; the
                  // onboarding POST always carries them, so the wipe
                  // must happen here.
                  updateField('industry', v)
                  updateField('industryFields', {})
                }}
              >
                {/* Round-84 fix: data-testid must sit on the TRIGGER —
                    shadcn's <Select> root is a Radix context provider
                    that renders no DOM node, so a testid there was
                    invisible to getByTestId (the onboarding-industry
                    spec could never click it). Mirrors the settings
                    page + field-level *-trigger testids. */}
                <SelectTrigger data-testid="onboarding-industry"><SelectValue placeholder={t('onboarding.chooseIndustry')} /></SelectTrigger>
                <SelectContent>
                  {INDUSTRIES.map((ind) => (
                    <SelectItem key={ind.id} value={ind.id} data-testid={`onboarding-industry-${ind.id}`}>{t(`onboarding.industryNames.${ind.id}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-slate-500 mt-1">{t('onboarding.industryHelp')}</p>
            </div>
            {/* Round-83 — industry-specific questions for the selected
                industry (Tier 2 industry-core, complete schema). Each
                field renders by type: select → shadcn Select with the
                schema's option list, multiselect → checkbox chips,
                text/url → Input. Answers live in
                formData.industryFields[id] (string | array). Required
                fields gate "Nästa" (see hasStructuredAnswer). */}
            {formData.industry && (
              <IndustryFieldsForm
                industry={formData.industry}
                value={formData.industryFields || {}}
                onChange={setIndustryAnswer}
                onToggleMulti={toggleIndustryMulti}
                testidPrefix="onboarding-industry-field"
                wrapperTestid="onboarding-industry-fields"
                heading={t('onboarding.questionsFor', { industry: t(`onboarding.industryNames.${formData.industry}`) })}
              />
            )}
            <div>
              <Label>{t('onboarding.locations')}</Label>
              <Input placeholder={t('onboarding.locationsPh')} value={formData.locations} onChange={(e) => updateField('locations', e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>{t('onboarding.salaryMin')}</Label>
                <Input type="number" placeholder="35000" value={formData.salaryMin} onChange={(e) => updateField('salaryMin', e.target.value)} />
              </div>
              <div>
                <Label>{t('onboarding.salaryMax')}</Label>
                <Input type="number" placeholder="60000" value={formData.salaryMax} onChange={(e) => updateField('salaryMax', e.target.value)} />
              </div>
            </div>
          </div>
        )
      case 1:
        return (
          <div className="space-y-4">
            <div>
              <Label>{t('onboarding.fullName')}</Label>
              <Input value={formData.name} onChange={(e) => updateField('name', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.personalNumber')}</Label>
              <Input placeholder="YYYYMMDD-XXXX" value={formData.personalNumber} onChange={(e) => updateField('personalNumber', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.address')}</Label>
              <Input value={formData.address} onChange={(e) => updateField('address', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.phone')}</Label>
              <Input type="tel" value={formData.phone} onChange={(e) => updateField('phone', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.linkedIn')}</Label>
              <Input placeholder="https://linkedin.com/in/..." value={formData.linkedInUrl} onChange={(e) => updateField('linkedInUrl', e.target.value)} />
            </div>
            <div>
              <Label>{t('onboarding.portfolio')}</Label>
              <Input placeholder="https://..." value={formData.portfolioUrl} onChange={(e) => updateField('portfolioUrl', e.target.value)} />
            </div>
          </div>
        )
      case 2:
        return (
          <div className="space-y-4">
            <div>
              <Label>{t('onboarding.workPreference')}</Label>
              <Select onValueChange={(v) => updateField('workPreference', v)} value={formData.workPreference}>
                <SelectTrigger><SelectValue placeholder={t('onboarding.chooseWorkType')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="remote">{t('onboarding.remote')}</SelectItem>
                  <SelectItem value="hybrid">{t('onboarding.hybrid')}</SelectItem>
                  <SelectItem value="onsite">{t('onboarding.onsite')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('onboarding.employmentType')}</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2" data-testid="onboarding-employmentType">
                {EMPLOYMENT_TYPE_OPTIONS.map((opt) => {
                  const isChecked = Array.isArray(formData.employmentTypes) && formData.employmentTypes.includes(opt.value)
                  return (
                    <label
                      key={opt.value}
                      className="flex items-center gap-2 text-sm text-slate-700 px-2.5 py-1.5 rounded-md border border-slate-200 hover:border-slate-300 hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => updateField('employmentTypes',
                          isChecked
                            ? formData.employmentTypes.filter((x) => x !== opt.value)
                            : [...(Array.isArray(formData.employmentTypes) ? formData.employmentTypes : []), opt.value],
                        )}
                        data-testid={`onboarding-employmentType-${opt.value}`}
                      />
                      <span>{t(`onboarding.employmentTypes.${opt.value}`)}</span>
                    </label>
                  )
                })}
              </div>
            </div>
            <div>
              <Label>{t('onboarding.avoidIndustries')}</Label>
              <div className="grid grid-cols-2 gap-2 mt-2">
                {[
                  { value: 'Försvar', key: 'defense' },
                  { value: 'Tobak', key: 'tobacco' },
                  { value: 'Spel', key: 'gambling' },
                  { value: 'Olja & Gas', key: 'oilGas' },
                ].map(({ value, key }) => (
                  <div key={value} className="flex items-center space-x-2">
                    <Checkbox id={value} checked={formData.avoidedIndustries.includes(value)} onCheckedChange={(checked) => {
                      if (checked) updateField('avoidedIndustries', [...formData.avoidedIndustries, value])
                      else updateField('avoidedIndustries', formData.avoidedIndustries.filter(i => i !== value))
                    }} />
                    <Label htmlFor={value} className="text-sm">{t(`onboarding.industries.${key}`)}</Label>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      case 3:
        return (
          <div className="space-y-4">
            {/* CV upload — mirrors /settings so the same drag-and-drop
                component is reused. We pass an empty profile object since
                a brand-new onboarding user has no existing cvFileName
                yet; once the file uploads the cvText is written to the
                profiles collection (server-side via /api/upload-cv) so
                the post-onboarding profile load picks it up. */}
            <div className="rounded-lg border border-slate-200 p-4 space-y-3 bg-white">
              <p className="text-sm font-medium text-slate-800">{t('onboarding.uploadCv')}</p>
              <CVFileUpload profile={{}} onChanged={() => { /* server already stored cvText */ }} />
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {t('onboarding.uploadCvHelp')}{' '}
                <Link
                  href="/settings"
                  className="text-indigo-600 hover:text-indigo-700 underline underline-offset-2"
                >
                  {t('onboarding.settingsLink')}
                </Link>
                .
              </p>
            </div>
            <div className="bg-indigo-50 border border-indigo-100 p-4 rounded-lg space-y-2">
              <h4 className="font-semibold text-indigo-900">{t('onboarding.summary')}</h4>
              <p className="text-sm text-indigo-800">{t('onboarding.jobTitlesLine', { value: formData.desiredTitles || t('onboarding.notSpecified') })}</p>
              <p className="text-sm text-indigo-800">{t('onboarding.experienceLine', { value: formData.experienceLevel ? t(`onboarding.${({ entry: 'junior', mid: 'mid', senior: 'senior' })[formData.experienceLevel] || 'notSpecified'}`) : t('onboarding.notSpecified') })}</p>
              <p className="text-sm text-indigo-800">{t('onboarding.locationLine', { value: formData.locations || t('onboarding.notSpecified') })}</p>
              <p className="text-sm text-indigo-800">{t('onboarding.salaryLine', { min: formData.salaryMin || '0', max: formData.salaryMax || '0' })}</p>
              <p className="text-sm text-indigo-800">
                {t('onboarding.employmentLine', { value: Array.isArray(formData.employmentTypes) && formData.employmentTypes.length > 0
                  ? formData.employmentTypes
                      .map((value) => t(`onboarding.employmentTypes.${value}`))
                      .join(', ')
                  : t('onboarding.allEmploymentTypes') })}
              </p>
            </div>
            {/* Round-46 / Bug 1 followup — Förhandsvisa AI-mejl.
                Surfaces the wire contract: a button generates a
                preview of the AI-written email body using the user's
                current profile (jobTitle = formData.desiredTitles,
                company = empty since onboarding hasn't picked one yet).
                On success, displays the body in a read-only block +
                the cvShortWarning chip. data-testid="onboarding-email-preview"
                locks the section for the e2e test below. */}
            <EmailPreviewPanel
              isGeneratingPreview={isGeneratingPreview}
              previewError={previewError}
              previewCvShortWarning={previewCvShortWarning}
              previewBody={previewBody}
              onGenerate={onGeneratePreview}
            />
          </div>
        )
    }
  }

  return (
    <ErrorBoundary>
      {celebrate && <Confetti />}
      <div className="min-h-screen bg-indigo-50/40 flex items-center justify-center p-6 relative">
        <div className="absolute right-4 top-4 z-10">
          <LanguageSwitcher />
        </div>
        <Card className="w-full max-w-lg border-indigo-100 shadow-sm">
          <CardHeader>
            <div className="flex justify-between items-center mb-2">
              <CardTitle className="text-indigo-900">{t('onboarding.createProfile')}</CardTitle>
              <span className="text-sm text-indigo-500">{t('onboarding.stepOf', { n: step + 1, total: STEPS.length })}</span>
            </div>
            <Progress value={progress} className="h-2" />
            <div className="flex justify-between mt-2">
              {STEPS.map((s, i) => (
                <span key={s} className={`text-xs ${i === step ? 'text-indigo-600 font-medium' : 'text-indigo-300'}`}>{t(`onboarding.step${i + 1}`)}</span>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {/* Round-94: 250ms fade/slide between wizard steps (max 300ms
                per the polish brief). AnimatePresence mode="wait" lets
                the outgoing step exit before the next enters. */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={step}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
              >
                {renderStep()}
              </motion.div>
            </AnimatePresence>
            <div className="flex justify-between mt-6">
              <Button variant="outline" onClick={handleBack} disabled={step === 0} className="gap-2">
                <ChevronLeft className="w-4 h-4" /> {t('onboarding.back')}
              </Button>
              <Button 
                onClick={handleNext} 
                disabled={isSubmitting}
                className="gap-2 bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isSubmitting ? (
                  <>{t('onboarding.saving')}</>
                ) : step === STEPS.length - 1 ? (
                  <><Check className="w-4 h-4" /> {t('onboarding.finish')}</>
                ) : (
                  <>{t('onboarding.next')} <ChevronRight className="w-4 h-4" /></>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ErrorBoundary>
  )
}

// Round-94: memoized Förhandsvisa AI-mejl panel. Extracted from the
// Granska-step JSX so typing in earlier wizard steps can never re-render
// this block (props are primitives + a stable onGenerate). While the AI
// works, a skeleton shimmer replaces the body area — no spinner flash.
const EmailPreviewPanel = memo(function EmailPreviewPanel({
  isGeneratingPreview,
  previewError,
  previewCvShortWarning,
  previewBody,
  onGenerate,
}) {
  const t = useT()

  return (
    <div
      className="rounded-lg border border-amber-100 bg-amber-50/50 p-4 space-y-3"
      data-testid="onboarding-email-preview"
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-amber-900">{t('onboarding.previewEmail')}</p>
          <p className="text-[11px] text-amber-800 mt-0.5">
            {t('onboarding.previewDescription')}
          </p>
        </div>
        <Button
          type="button"
          onClick={onGenerate}
          disabled={isGeneratingPreview}
          data-testid="onboarding-email-preview-btn"
          className="gap-2 bg-slate-900 hover:bg-slate-800 text-white"
        >
          {isGeneratingPreview ? (
            <><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('onboarding.generating')}</>
          ) : (
            <><Sparkles className="w-3.5 h-3.5" /> {t('onboarding.generatePreview')}</>
          )}
        </Button>
      </div>
      {previewError ? (
        <p className="text-xs text-red-700" data-testid="onboarding-email-preview-error">
          {previewError}
        </p>
      ) : null}
      {previewCvShortWarning ? (
        <p
          className="text-xs text-amber-700 bg-amber-100 border border-amber-200 rounded px-2 py-1.5"
          data-testid="onboarding-email-preview-cv-warning"
        >
          {t('onboarding.shortCvWarning')}
        </p>
      ) : null}
      {isGeneratingPreview ? (
        <div className="space-y-2" data-testid="onboarding-email-preview-loading">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ) : null}
      {previewBody ? (
        <pre
          className="text-[12px] text-slate-800 bg-white border border-slate-200 rounded p-3 whitespace-pre-wrap font-sans leading-relaxed"
          data-testid="onboarding-email-preview-body"
        >
          {previewBody}
        </pre>
      ) : null}
    </div>
  )
})
