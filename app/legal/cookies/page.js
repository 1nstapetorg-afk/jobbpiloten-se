import Link from 'next/link'
import { Plane, Shield, Cookie, Check, X, Eye, Settings as SettingsIcon } from 'lucide-react'
import Section from '@/components/legal/Section'
import { SUPPORT_EMAIL } from '@/lib/siteConfig'
import { getRequestLocale } from '@/lib/i18n/server'
import { getLegal } from '@/lib/i18n/legal'
import { createTranslator } from '@/lib/i18n/translate'

// i18n — Server Component. Legal prose ships in sv/en only (see
// lib/i18n/legal.js); other locales fall back to the English copy with
// a translated notice banner below (same pattern as /privacy + /terms).
export async function generateMetadata() {
  const locale = await getRequestLocale()
  const c = getLegal(locale).cookies
  return {
    title: `${c.badge} — JobbPiloten`,
    description: c.subtitle,
  }
}

async function getCookiesData() {
  const locale = await getRequestLocale()
  return { locale, copy: getLegal(locale), t: createTranslator(locale) }
}

// ---- Cookie table (single source of truth) ----
// Names, provider, duration and category are locale-independent
// technical data, so they live HERE (a unit test,
// tests/unit/legal-text-expansion.test.mjs, locks the 5-necessary /
// 0-analytics / 0-marketing invariant against this array). Only the
// human-readable `purpose` column is translated — pulled from the
// locale dictionary via `cookiePurpose[name]` at render time.
const COOKIES = [
  { name: '__session', category: 'necessary', provider: 'JobbPiloten (Clerk)', duration: 'Session' },
  { name: 'demoUserId', category: 'necessary', provider: 'JobbPiloten', duration: '30 dagar' },
  { name: 'cookieConsent', category: 'necessary', provider: 'JobbPiloten', duration: '365 dagar' },
  { name: 'CSRF-token', category: 'necessary', provider: 'Clerk', duration: 'Session' },
  { name: '__cf_bm', category: 'necessary', provider: 'Cloudflare', duration: '30 minuter' },
]

export default async function CookiesPage() {
  const { locale, copy, t } = await getCookiesData()
  const c = copy.cookies
  const updated = '2026-07-12'

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="border-b border-slate-100 bg-white sticky top-0 z-30">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center">
              <Plane className="w-4 h-4 text-white -rotate-45" />
            </div>
            <span className="font-semibold">JobbPiloten</span>
          </Link>
          <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">{c.backHome}</Link>
        </div>
      </nav>

      <main className="container mx-auto px-4 py-12 max-w-3xl">
        <header className="mb-10">
          <div className="inline-flex items-center gap-2 bg-amber-50 text-amber-800 text-xs font-semibold px-3 py-1 rounded-full mb-4 border border-amber-200">
            <Cookie className="w-3 h-3" /> {c.badge}
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-slate-900 leading-tight">{c.title}</h1>
          <p className="text-slate-600 mt-3 text-lg">{c.subtitle}</p>
          <p className="text-xs text-slate-400 mt-3 flex items-center gap-1.5">
            {c.updated}: {updated}
          </p>
        </header>

        <LegalNotice locale={locale} t={t} />

        {/* ---- Top-line summary ---- */}
        <div className="rounded-2xl bg-white border border-slate-100 shadow-sm p-6 md:p-8 mb-6">
          <div className="grid sm:grid-cols-3 gap-4" data-testid="cookies-summary">
            <SummaryCard icon={Check} tone="emerald" label={c.summary.necessary} count={COOKIES.filter((ck) => ck.category === 'necessary').length} note={c.summary.necessaryNote} />
            <SummaryCard icon={X} tone="slate" label={c.summary.analytics} count={0} note={c.summary.analyticsNote} />
            <SummaryCard icon={X} tone="slate" label={c.summary.marketing} count={0} note={c.summary.marketingNote} />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-100 shadow-sm divide-y divide-slate-100">
          <Section icon={Shield} title={c.s1title}>
            <p>{c.s1a}</p>
            <p className="mt-2">{c.s1b}</p>
          </Section>

          <Section icon={Eye} title={c.s2title}>
            <p>{c.s2a}</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-xs border-collapse" data-testid="cookies-table">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-600">
                    <th className="py-2 pr-3 font-semibold">{c.tableTh[0]}</th>
                    <th className="py-2 pr-3 font-semibold">{c.tableTh[1]}</th>
                    <th className="py-2 pr-3 font-semibold">{c.tableTh[2]}</th>
                    <th className="py-2 pr-3 font-semibold">{c.tableTh[3]}</th>
                    <th className="py-2 font-semibold">{c.tableTh[4]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {COOKIES.map((ck) => (
                    <tr key={ck.name} data-testid={`cookie-row-${ck.name}`}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">{ck.name}</td>
                      <td className="py-2 pr-3 text-slate-600 leading-snug">{c.cookiePurpose[ck.name]}</td>
                      <td className="py-2 pr-3 text-slate-600">{ck.provider}</td>
                      <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">{ck.duration}</td>
                      <td className="py-2"><CategoryPill category={ck.category} label={c.catNecessary} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section icon={SettingsIcon} title={c.s3title}>
            <p>{c.s3lead}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>
                <strong>{c.s3li1a}</strong>{c.s3li1b}{' '}
                <a href="https://support.google.com/chrome/answer/95647" target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">Chrome</a>,{' '}
                <a href="https://support.mozilla.org/sv/kb/webblocsare-och-spårning" target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">Firefox</a>,{' '}
                <a href="https://support.apple.com/sv-se/guide/safari/ibrw1075/mac" target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">Safari</a>.
              </li>
              <li>{c.s3li2}</li>
              <li>
                <strong>{c.s3li3a}</strong> {c.s3li3b.replace('via', '')}{' '}
                <Link href="/settings" className="text-indigo-600 hover:underline">Settings</Link>.
              </li>
            </ul>
            <p className="mt-3">{c.s3end}</p>
          </Section>

          <Section title={c.s4title}>
            <p>
              {c.s4a}{' '}
              <Link href="/privacy" className="text-indigo-600 hover:underline">{c.s4link}</Link>.
            </p>
          </Section>

          <Section title={c.s5title}>
            <p>{c.s5a}</p>
            <p className="mt-3">
              {c.s5b} <a href={`mailto:${SUPPORT_EMAIL}`} className="text-indigo-600 hover:underline">{SUPPORT_EMAIL}</a>.
            </p>
          </Section>
        </div>

        <p className="text-xs text-slate-400 mt-8 text-center">
          {c.footer1} <Link href="/privacy" className="underline hover:text-slate-900">{c.footer1Link}</Link> {c.footer2} <Link href="/terms" className="underline hover:text-slate-900">{c.footer2Link}</Link>{c.footerDot}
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

function SummaryCard({ icon: Icon, tone, label, count, note }) {
  const tones = {
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    slate: 'bg-slate-50 border-slate-200 text-slate-700',
  }[tone]
  return (
    <div className={`rounded-lg border p-4 ${tones}`} data-testid={`cookies-summary-${label.toLowerCase()}`}>
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4" />
        <span className="text-sm font-semibold">{label}</span>
      </div>
      <div className="text-2xl font-bold tabular-nums">{count}</div>
      <div className="text-[11px] opacity-80">{note}</div>
    </div>
  )
}

function CategoryPill({ category, label }) {
  const map = {
    necessary: { className: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
    analytics: { className: 'bg-amber-100 text-amber-800 border-amber-200' },
    marketing: { className: 'bg-rose-100 text-rose-800 border-rose-200' },
  }[category] || { className: 'bg-slate-100 text-slate-700 border-slate-200' }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${map.className}`}>
      {label}
    </span>
  )
}
