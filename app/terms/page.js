import Link from 'next/link'
import { FileText, Clock, CheckCircle2, ShieldCheck, CreditCard, Bell, Zap, AlertTriangle, Gavel, Mail } from 'lucide-react'
import Section from '@/components/legal/Section'
import { SUPPORT_EMAIL } from '@/lib/siteConfig'
import { getRequestLocale } from '@/lib/i18n/server'
import { getLegal } from '@/lib/i18n/legal'
import { createTranslator } from '@/lib/i18n/translate'

// Locale-aware SEO metadata (same pattern as app/privacy/page.js).
export async function generateMetadata() {
  const locale = await getRequestLocale()
  const c = getLegal(locale).terms
  return {
    title: `${c.title} — JobbPiloten`,
    description: c.subtitle,
  }
}

// i18n — Server Component, so we resolve the locale from the request
// (cookie → Accept-Language → sv) instead of using the client useI18n()
// hook. Legal prose ships in sv/en only (see lib/i18n/legal.js); other
// locales fall back to English with a translated notice banner below.
async function getTermsData() {
  const locale = await getRequestLocale()
  return { locale, copy: getLegal(locale), t: createTranslator(locale) }
}

export default async function TermsPage() {
  const { locale, copy, t } = await getTermsData()
  const c = copy.terms
  const updated = '2026-07-12'

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="border-b border-slate-100 bg-white sticky top-0 z-30">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center">
              <FileText className="w-4 h-4 text-white" />
            </div>
            <span className="font-semibold">JobbPiloten</span>
          </Link>
          <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">{c.backHome}</Link>
        </div>
      </nav>

      <main className="container mx-auto px-4 py-12 max-w-3xl">
        <header className="mb-10">
          <div className="inline-flex items-center gap-2 bg-indigo-50 text-indigo-700 text-xs font-semibold px-3 py-1 rounded-full mb-4 border border-indigo-100">
            <FileText className="w-3 h-3" /> {c.title}
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-slate-900 leading-tight">{c.title}</h1>
          <p className="text-slate-600 mt-3 text-lg">
            {c.subtitle}
          </p>
          <p className="text-xs text-slate-400 mt-3 flex items-center gap-1.5">
            <Clock className="w-3 h-3" /> {c.updated}: {updated}
          </p>
        </header>

        <LegalNotice locale={locale} t={t} />

        <div className="rounded-2xl bg-white border border-slate-100 shadow-sm divide-y divide-slate-100">
          <Section icon={CheckCircle2} title={c.s1title}>
            <p><strong>{c.s1what}</strong></p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {c.s1li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
            <p className="mt-3">
              <strong>{c.s1not}</strong> {c.s1notBody}
            </p>
          </Section>

          <Section icon={ShieldCheck} title={c.s2title}>
            <ul className="list-disc pl-6 space-y-1">
              {c.s2li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </Section>

          <Section icon={CreditCard} title={c.s3title}>
            <ul className="list-disc pl-6 space-y-1">
              {c.s3li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </Section>

          <Section title={c.s4title}>
            <ul className="list-disc pl-6 space-y-2">
              {c.s4li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </Section>

          <Section icon={Bell} title={c.s5title}>
            <ul className="list-disc pl-6 space-y-2">
              {c.s5li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </Section>

          <Section title={c.s6title}>
            <ul className="list-disc pl-6 space-y-1">
              {c.s6li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </Section>

          <Section title={c.s7title}>
            <p>{c.s7lead}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {c.s7li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
            <p className="mt-3">{c.s7end}</p>
          </Section>

          <Section title={c.s8title}>
            <ul className="list-disc pl-6 space-y-1">
              {c.s8li.map((item, i) => <li key={i}>{item}</li>)}
              <li>
                {copy.locale === 'sv' ? 'För information om cookies, se vår ' : 'For information about cookies, see our '}
                <Link href="/legal/cookies" className="text-indigo-600 hover:underline" data-testid="terms-cookies-link">
                  {copy.locale === 'sv' ? 'cookie-policy' : 'cookie policy'}
                </Link>.
              </li>
            </ul>
          </Section>

          <Section icon={Zap} title={c.s9title}>
            <p>{c.s9a}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {c.s9li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
            <p className="mt-3">{c.s9end}</p>
          </Section>

          <Section icon={AlertTriangle} title={c.s10title}>
            <p>{c.s10a}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {c.s10li.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
            <p className="mt-3">{c.s10end}</p>
          </Section>

          <Section icon={Gavel} title={c.s11title}>
            <p>{c.s11a}</p>
            <p className="mt-2">
              {c.s11b}{' '}
              <a href="https://ec.europa.eu/consumers/odr/" target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{c.s11link}</a>.
            </p>
          </Section>

          <Section icon={Mail} title={c.s12title}>
            <p>
              {c.s12a} <a href={`mailto:${SUPPORT_EMAIL}`} className="text-indigo-600 hover:underline">{SUPPORT_EMAIL}</a>.
            </p>
          </Section>
        </div>

        <p className="text-xs text-slate-400 mt-8 text-center">
          {c.footer} <Link href="/privacy" className="underline hover:text-slate-900">{c.footerLink}</Link> {c.footerTail}
        </p>
      </main>
    </div>
  )
}

function LegalNotice({ locale, t }) {
  if (locale === 'sv' || locale === 'en') return null
  const msg = t('legal.notice')
  if (!msg || msg === 'legal.notice') return null
  return (
    <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      {msg}
    </div>
  )
}
