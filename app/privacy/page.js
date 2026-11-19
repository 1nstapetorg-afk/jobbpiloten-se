import Link from 'next/link'
import { Plane, Database, Eye, Shield, Mail, Clock, Bot, Users, Lock, IdCard, Cookie } from 'lucide-react'
import Section from '@/components/legal/Section'
import { LEGAL_COMPANY_NAME, PRIVACY_EMAIL } from '@/lib/siteConfig'
import { getRequestLocale } from '@/lib/i18n/server'
import { getLegal } from '@/lib/i18n/legal'
import { createTranslator } from '@/lib/i18n/translate'

// Locale-aware SEO metadata — the <title> and description follow the
// visitor's language (sv/en; other locales fall back to the English
// legal copy via getLegal()).
export async function generateMetadata() {
  const locale = await getRequestLocale()
  const p = getLegal(locale).privacy
  return {
    title: `${p.title} — JobbPiloten`,
    description: p.subtitle,
  }
}

// i18n — this is a Server Component, so it can't use the client
// useI18n() hook. Instead we resolve the locale from the request
// (cookie → Accept-Language → sv) and build a translator directly (see
// lib/i18n/legal.js — legal prose ships in sv/en only; other locales fall
// back to English with a translated notice banner rendered by
// <LegalNotice /> below).
async function getLegalData() {
  const locale = await getRequestLocale()
  return { locale, copy: getLegal(locale), t: createTranslator(locale) }
}

export default async function PrivacyPage() {
  const { locale, copy, t } = await getLegalData()
  const p = copy.privacy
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
          <Link href="/" className="text-sm text-slate-600 hover:text-slate-900">{p.backHome}</Link>
        </div>
      </nav>

      <main className="container mx-auto px-4 py-12 max-w-3xl">
        <header className="mb-10">
          <div className="inline-flex items-center gap-2 bg-emerald-50 text-emerald-700 text-xs font-semibold px-3 py-1 rounded-full mb-4 border border-emerald-100">
            <Shield className="w-3 h-3" /> {p.badge}
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-slate-900 leading-tight">{p.title}</h1>
          <p className="text-slate-600 mt-3 text-lg">
            {p.subtitle}
          </p>
          <p className="text-xs text-slate-400 mt-3 flex items-center gap-1.5">
            <Clock className="w-3 h-3" /> {p.updated}: {updated}
          </p>
        </header>

        <LegalNotice t={t} locale={locale} />

        <div className="rounded-2xl bg-white border border-slate-100 shadow-sm divide-y divide-slate-100">
          <Section icon={Eye} title={p.s1title}>
            <p>
              {p.s1a.replace('{company}', LEGAL_COMPANY_NAME)}
            </p>
            <p className="mt-2">
              {p.s1b}
              <a href={`mailto:${PRIVACY_EMAIL}`} className="text-indigo-600 hover:underline ml-1">{PRIVACY_EMAIL}</a>.
            </p>
          </Section>

          <Section icon={Database} title={p.s2title}>
            <p>{p.s2lead}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {p.s2li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section icon={Bot} title={p.s3title}>
            <p>{p.s3a}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {p.s3li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section icon={IdCard} title={p.s4title}>
            <p>{p.s4a}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {p.s4li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section title={p.s5title}>
            <ul className="list-disc pl-6 space-y-2">
              {p.s5li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section title={p.s6title}>
            <ul className="list-disc pl-6 space-y-1">
              {p.s6li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section icon={Users} title={p.s7title}>
            <p>{p.s7a}</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-600">
                    <th className="py-2 pr-3 font-semibold">{p.s7th[0]}</th>
                    <th className="py-2 pr-3 font-semibold">{p.s7th[1]}</th>
                    <th className="py-2 pr-3 font-semibold">{p.s7th[2]}</th>
                    <th className="py-2 font-semibold">{p.s7th[3]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {p.s7rows.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2 pr-3">{r[0]}</td>
                      <td className="py-2 pr-3">{r[1]}</td>
                      <td className="py-2 pr-3">{r[2]}</td>
                      <td className="py-2"><a href={r[4]} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{r[3]}</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] text-slate-500">{p.s7note}</p>
          </Section>

          <Section title={p.s8title}>
            <p>{p.s8a}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {p.s8li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section icon={Clock} title={p.s9title}>
            <ul className="list-disc pl-6 space-y-1">
              {p.s9li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section title={p.s10title}>
            <p>{p.s10lead}</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {p.s10li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
            <p className="mt-3">
              {p.s10b.replace('{email}', PRIVACY_EMAIL)}
            </p>
          </Section>

          <Section icon={Cookie} title={p.s11title}>
            <p>{p.s11a}</p>
            <p className="mt-2">
              {p.s11b}{' '}
              <Link href="/legal/cookies" className="text-indigo-600 hover:underline" data-testid="privacy-cookies-link">{p.s11link}</Link>.
            </p>
          </Section>

          <Section icon={Shield} title={p.s12title}>
            <ul className="list-disc pl-6 space-y-1">
              {p.s12li.map((item, i) => <li key={i}>{md(item)}</li>)}
            </ul>
          </Section>

          <Section icon={Mail} title={p.s13title}>
            <p>
              {p.s13a.replace('Integritetsskyddsmyndigheten (IMY)', '')}
              <a href="https://www.imy.se/" target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">Integritetsskyddsmyndigheten (IMY)</a>.
            </p>
          </Section>
        </div>

        <p className="text-xs text-slate-400 mt-8 text-center">
          {p.footer.more} <Link href="/terms" className="underline hover:text-slate-900">{p.footer.termsLink}</Link>.
          {' '}{p.footer.ext}{' '}
          <Link href="/extension-privacy" className="underline hover:text-slate-900" data-testid="footer-extension-privacy">{p.footer.extLink}</Link>.
        </p>
      </main>
    </div>
  )
}

// Render a mini-markdown string: **bold** → <strong>, everything else
// as plain text. Used so the dictionary keeps single-line strings while
// the UI still shows emphasised labels.
function md(str) {
  if (!str) return null
  const parts = str.split(/\*\*(.+?)\*\*/g)
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>
  )
}

// Shown when the visitor's locale isn't sv/en — points them at the
// English text they're about to read so nothing looks silently broken.
// Same predicate as /terms and /legal/cookies: the banner is a property of
// the *visitor's* locale, not of the dictionary we fell back to, so it must
// be translated (t('legal.notice')) rather than read from the English copy.
function LegalNotice({ t, locale }) {
  if (locale === 'sv' || locale === 'en') return null
  const msg = t('legal.notice')
  if (!msg || msg === 'legal.notice') return null
  return (
    <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      {msg}
    </div>
  )
}
