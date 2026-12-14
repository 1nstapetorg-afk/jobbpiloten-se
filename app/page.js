'use client'
import { useState, useEffect } from 'react'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useUser } from '@/hooks/useAuth'
import { trackEventClient, trackPlausible } from '@/lib/analytics'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Plane, Sparkles, FileText, Check, Zap, Trophy, ArrowRight,
  PlayCircle, Bot, Users, Star, Rocket, AlertTriangle, Briefcase,
  HelpCircle, Shield, Lock, Quote, MapPin, ShieldCheck, Menu, X,
} from 'lucide-react'
import UserMenu from '@/components/UserMenu'
import { useI18n } from '@/components/LanguageProvider'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { SUPPORT_EMAIL } from '@/lib/siteConfig'

// Round-94 — the landing navbar uses the shared <UserMenu /> (single
// 36px avatar + dropdown: Profil / Inställningar / Logga ut) instead of
// Clerk's <UserButton /> — the old markup rendered TWO avatar elements
// when signed in. See components/UserMenu.jsx.

// Round-34 (Part 1) — interactive landing demo. Client component,
// self-contained state machine + Framer Motion + Framer-free
// confetti. Lazy-imported is not needed because the component
// already guards the desktop-only block behind `hidden md:block`
// so SSR cost is just the section skeleton + the mobile fallback
// shell.
import InteractiveDemo from '@/components/InteractiveDemo'

// Round-94 followup (reviewer fix): the old `SafeUserButton` wrapper
// around Clerk's <UserButton /> was removed along with the Clerk
// dynamic import — <UserMenu /> (components/UserMenu.jsx) is the
// single avatar surface now.

export default function LandingPage() {
  // i18n — translator bound to the active locale (LanguageProvider in
  // app/providers.js). Falls back to Swedish for missing keys.
  // Round-97 — `locale` is needed for locale-aware number formatting
  // (sv: "1 247", en: "1,247"). Public-stat labels now come from the
  // dictionary instead of the API's baked Swedish display string.
  const { t, locale } = useI18n()
  const [annual, setAnnual] = useState(true)
  // Round-94: mobile nav drawer state.
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [loadingTier, setLoadingTier] = useState(null)
  // Round-34 / Public stats — wire landing copy to real aggregate
  // counts from /api/public/stats. null = "loading or fetch failed";
  // the JSX renders hardcoded fallback copy in either case so a
  // Mongo blip or a stale-network event never strands the visitor
  // on a broken-looking landing. The fetch is unauthenticated + has
  // no client-side body, so a single useEffect with [] deps is the
  // right pattern (no need to refetch on user state change).
  const [publicStats, setPublicStats] = useState(null)
  // Round-89 — waitlist form state ('idle' | 'loading' | 'done').
  const [waitlistEmail, setWaitlistEmail] = useState('')
  const [waitlistState, setWaitlistState] = useState('idle')
  const { isSignedIn, user } = useUser()
  const router = useRouter()

  useEffect(() => {
    let cancelled = false
    fetch('/api/public/stats')
      .then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
      .then(data => { if (!cancelled) setPublicStats(data) })
      .catch(() => { if (!cancelled) setPublicStats(null) })
    return () => { cancelled = true }
  }, [])

  // Part 10: fire landing_page_view on mount. Uses sendBeacon
  // under the hood so the event survives the click-to-CTA
  // navigation (a fetch would be cancelled on route change).
  // Single fire per mount; navigation back to "/" creates a new
  // mount and a new event, which is the user-visible behaviour
  // we want.
  useEffect(() => {
    trackEventClient('landing_page_view', { hasClerk: isSignedIn ? '1' : '0' })
  }, [isSignedIn])

  const startCheckout = async (tier) => {
    if (!isSignedIn) {
      // Part 10: signup_started — fired when the user clicks a
      // pricing-tier CTA without being signed in. The sign-up
      // page reads `?tier=X` to pre-select the plan; we also
      // fire the event here so the analytics has a record of
      // the click even if the user navigates back without
      // completing sign-up.
      trackEventClient('signup_started', { tier, interval: annual ? 'year' : 'month' })
      router.push(`/sign-up?tier=${tier}&interval=${annual ? 'year' : 'month'}`)
      return
    }
    setLoadingTier(tier)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier, interval: annual ? 'year' : 'month' }),
      })
      const json = await res.json()
      if (json.url) {
        window.location.href = json.url
      } else {
        alert(json.error || t('landing.pricing.checkoutError'))
        setLoadingTier(null)
      }
    } catch (e) {
      alert(t('landing.pricing.error') + ' ' + e.message)
      setLoadingTier(null)
    }
  }

  // Round-89 — waitlist signup. POSTs to /api/waitlist (public route):
  // 201 = added, 409 = already queued (both land on the success state),
  // anything else surfaces a Swedish error toast and keeps the form
  // editable so the visitor can retry.
  const handleWaitlist = async (e) => {
    e.preventDefault()
    const email = waitlistEmail.trim()
    if (!email) return
    setWaitlistState('loading')
    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 201) {
        setWaitlistState('done')
        trackPlausible('waitlist_signup')
        toast.success(t('landing.waitlist.success'))
      } else if (res.status === 409) {
        setWaitlistState('done')
        toast.success(t('landing.waitlist.already'))
      } else {
        setWaitlistState('idle')
        toast.error(data?.error || t('landing.waitlist.error'))
      }
    } catch (err) {
      setWaitlistState('idle')
      toast.error(t('landing.waitlist.networkError'))
    }
  }

  const tiers = [
    {
      name: 'Elite', subtitle: t('landing.pricing.tiers.elite.subtitle'),
      monthly: 649, annual: 6490,
      color: 'from-amber-500/10 to-yellow-500/5',
      border: 'border-amber-200',
      cta: t('landing.pricing.tiers.elite.cta'), icon: Trophy,
      // Indices (0-based) of features that carry the "AI help" tooltip.
      // Explicit instead of a text regex so it works across locales.
      aiFeatureIdx: [1],
      features: [
        t('landing.pricing.tiers.elite.f1'),
        t('landing.pricing.tiers.elite.f2'),
        t('landing.pricing.tiers.elite.f3'),
        t('landing.pricing.tiers.elite.f4'),
        t('landing.pricing.tiers.elite.f5'),
        t('landing.pricing.tiers.elite.f6'),
      ],
      badge: null,
    },
    {
      name: 'Professional', subtitle: t('landing.pricing.tiers.professional.subtitle'),
      monthly: 291, annual: 2910,
      color: 'from-indigo-600 via-indigo-700 to-indigo-800',
      textColor: 'text-white',
      border: 'ring-4 ring-indigo-500/40 border-indigo-600',
      cta: t('landing.pricing.tiers.professional.cta'), icon: Rocket,
      aiFeatureIdx: [4],
      features: [
        t('landing.pricing.tiers.professional.f1'),
        t('landing.pricing.tiers.professional.f2'),
        t('landing.pricing.tiers.professional.f3'),
        t('landing.pricing.tiers.professional.f4'),
        t('landing.pricing.tiers.professional.f5'),
      ],
      badge: t('landing.pricing.mostPopular'), popular: true,
    },
    {
      name: 'Basic', subtitle: t('landing.pricing.tiers.basic.subtitle'),
      monthly: 124, annual: 1240,
      color: 'from-slate-100 to-slate-50',
      border: 'border-slate-200',
      cta: t('landing.pricing.tiers.basic.cta'), icon: Zap,
      aiFeatureIdx: [],
      features: [
        t('landing.pricing.tiers.basic.f1'),
        t('landing.pricing.tiers.basic.f2'),
        t('landing.pricing.tiers.basic.f3'),
        t('landing.pricing.tiers.basic.f4'),
        t('landing.pricing.tiers.basic.f5'),
      ],
      badge: null,
    },
  ]




  const primaryCta = isSignedIn ? '/dashboard' : '/sign-up'
  const primaryCtaLabel = isSignedIn ? t('landing.hero.ctaDashboard') : t('landing.hero.ctaTrial')

  // Round-97 (Task 3) — the public-stats endpoint returns
  // `appsCountDisplayText` with a Swedish label baked in, which made
  // the English landing read "4 530 personliga brev skrivna". Use the
  // numeric `appsCount` + the translated label instead, and format the
  // number for the active locale. Same privacy floor as the API
  // (MIN_VISIBLE_COUNT = 100): below it we keep the honest placeholder.
  const PUBLIC_STATS_MIN = 100
  const PLACEHOLDER_LETTERS = 1247
  const lettersCount = publicStats && Number.isFinite(publicStats.appsCount) && publicStats.appsCount >= PUBLIC_STATS_MIN
    ? publicStats.appsCount
    : PLACEHOLDER_LETTERS
  const formatCount = (n) => new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'sv-SE').format(n)

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Nav */}
      <nav className="border-b border-slate-200/70 dark:border-slate-800 sticky top-0 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md z-40 pt-safe">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            {/* Round-97 — brand mark now matches the dashboard's
                `from-indigo-600 to-indigo-500` gradient tile. */}
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-600 to-indigo-500 flex items-center justify-center shadow-sm">
              <Plane className="w-5 h-5 text-white -rotate-45" />
            </div>
            <span className="font-bold text-lg text-slate-900 dark:text-white">JobbPiloten</span>
            {/* Subtle "Beta" badge next to logo — soft-launch marker.
                Hidden on the smallest viewports so the navbar stays tidy. */}
            <Badge
              variant="outline"
              data-testid="landing-beta-badge"
              title={t('landing.nav.betaTitle')}
              className="ml-1 text-[10px] font-semibold px-1.5 py-0 bg-amber-50 text-amber-700 border-amber-200 hidden sm:inline-flex"
            >
              Beta
            </Badge>
          </Link>
          {/* Round-94: mobile hamburger — toggles the slide-down drawer
              below. Desktop keeps the inline links. */}
          <button
            type="button"
            suppressHydrationWarning
            onClick={() => setMobileMenuOpen(v => !v)}
            aria-expanded={mobileMenuOpen}
            aria-controls="landing-mobile-menu"
            aria-label={mobileMenuOpen ? t('landing.nav.closeMenu') : t('landing.nav.openMenu')}
            data-testid="landing-mobile-menu-btn"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="hidden md:flex items-center gap-6 text-sm text-slate-600 dark:text-slate-300">
            <LanguageSwitcher />
            <a href="#hur" className="hidden md:block hover:text-slate-900">{t('landing.nav.howItWorks')}</a>
            <a href="#priser" className="hidden md:block hover:text-slate-900">{t('landing.nav.pricing')}</a>
            <a href="#faq" className="hidden md:block hover:text-slate-900">{t('landing.nav.faq')}</a>
            {!isSignedIn && (
              <>
                <Link href="/sign-in" className="hidden md:block hover:text-slate-900">{t('landing.nav.signIn')}</Link>
                <Link href="/sign-up"><Button className="bg-slate-900 hover:bg-slate-800">{t('landing.nav.startFree')}</Button></Link>
              </>
            )}
            {isSignedIn && (
              <>
                {/* Round-94 (Task 1C): hover-prefetch the dashboard route
                    so signed-in navigation feels instant. */}
                <Link href="/dashboard" onMouseEnter={() => router.prefetch('/dashboard')}><Button variant="outline">Dashboard</Button></Link>
                <UserMenu user={user} />
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Round-94: mobile slide-down drawer — same links as the desktop
          nav, animated with max-height/opacity so no JS library is
          needed. Closes on link click. */}
      <div
        id="landing-mobile-menu"
        className={`md:hidden overflow-hidden transition-all duration-300 ease-out motion-reduce:transition-none motion-reduce:duration-0 ${mobileMenuOpen ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'}`}
        data-testid="landing-mobile-menu"
      >
        <div className="container mx-auto px-4 py-3 space-y-1 border-b border-slate-200/70 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
          <a href="#hur" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900">{t('landing.nav.howItWorks')}</a>
          <a href="#priser" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900">{t('landing.nav.pricing')}</a>
          <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900">{t('landing.nav.faq')}</a>
          {!isSignedIn && (
            <>
              <Link href="/sign-in" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900">{t('landing.nav.signIn')}</Link>
              <Link href="/sign-up" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900 font-medium text-indigo-600">{t('landing.nav.startFree')}</Link>
            </>
          )}
          {isSignedIn && (
            <Link href="/dashboard" onMouseEnter={() => router.prefetch('/dashboard')} onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-slate-700 hover:text-slate-900 font-medium text-indigo-600">Dashboard</Link>
          )}
        </div>
      </div>

      {/* Hero */}
      <section className="container mx-auto px-4 pt-16 pb-24 grid md:grid-cols-2 gap-12 items-center">
        <div>
          <Badge variant="secondary" className="mb-6 bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-200 dark:border-indigo-500/30">
            <Sparkles className="w-3 h-3 mr-1" /> {t('landing.hero.badge')}
          </Badge>
          <h1 className="text-5xl md:text-6xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.05]">
            {t('landing.hero.title')}
            <span className="block text-slate-500 dark:text-slate-400">
              {t('landing.hero.titleAccent')}
            </span>
          </h1>
          <p className="mt-6 text-xl text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            {t('landing.hero.subtitle')}
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link href={primaryCta}>
              <Button size="lg" className="bg-slate-900 hover:bg-slate-800 text-base h-12 px-6 w-full sm:w-auto dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white">
                {primaryCtaLabel} <ArrowRight className="ml-2 w-4 h-4" />
              </Button>
            </Link>
            <Button size="lg" variant="outline" className="h-12 px-6" onClick={() => document.getElementById('hur')?.scrollIntoView({ behavior: 'smooth' })}>
              <PlayCircle className="mr-2 w-4 h-4" /> {t('landing.hero.seeHow')}
            </Button>
          </div>
          <div className="mt-8 flex items-center gap-6 text-sm text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-1"><Check className="w-4 h-4 text-emerald-500" /> {t('landing.hero.noCommitment')}</div>
            <div className="flex items-center gap-1"><Check className="w-4 h-4 text-emerald-500" /> {t('landing.hero.cancelAnytime')}</div>
            <div className="flex items-center gap-1"><Check className="w-4 h-4 text-emerald-500" /> {t('landing.hero.gdprSafe')}</div>
          </div>
        </div>
        <div className="relative">
          <div className="absolute -inset-6 bg-slate-200/50 dark:bg-indigo-500/10 rounded-3xl blur-3xl" />
          {/* Hero laptop mockup — fully CSS-built so the on-screen text
              can never drift away from the JobbPiloten narrative. The
              previous Unsplash hero (`HERO_IMG`) showed Shopify-style
              e-commerce content ("cart", "checkout", "store") which is
              misleading; this version mirrors the dashboard the user
              will actually use after sign-up: a job card, an AI-letter
              status, and a readiness check. Each block uses the same
              accent palette as the rest of the landing page (amber +
              indigo + emerald) so the visual reads as one product. */}
          <div
            data-testid="hero-laptop"
            className="relative rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card-hover w-full aspect-[4/3] overflow-hidden p-6 sm:p-10 flex items-center justify-center bg-white/70 dark:bg-slate-900/70 backdrop-blur-md"
          >
            {/* Faint dot-grid pattern — 28×28px tile of small slate dots
                generated via background-image. Kept deliberately quiet so
                the product mockup stays the focal point. */}
            <div
              className="absolute inset-0 opacity-40 pointer-events-none"
              style={{
                backgroundImage: 'radial-gradient(circle, rgba(100,116,139,0.18) 1.2px, transparent 1.2px)',
                backgroundSize: '28px 28px',
              }}
              aria-hidden="true"
            />
            <div className="relative w-full max-w-md mx-auto">
              {/* Laptop lid / screen frame */}
              <div className="relative bg-slate-900 rounded-t-2xl p-2 shadow-2xl">
                {/* Camera notch */}
                <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-slate-800" aria-hidden="true" />
                {/* Display area */}
                <div className="bg-white rounded-md overflow-hidden ring-1 ring-slate-900/10">
                  {/* Browser chrome — same traffic-light pattern as the nav bar */}
                  <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-slate-200 bg-slate-50">
                    <span className="w-2 h-2 rounded-full bg-red-400" aria-hidden="true" />
                    <span className="w-2 h-2 rounded-full bg-yellow-400" aria-hidden="true" />
                    <span className="w-2 h-2 rounded-full bg-green-400" aria-hidden="true" />
                    <span className="ml-3 text-[10px] text-slate-500 truncate font-medium">{t('landing.hero.laptop.url')}</span>
                  </div>
                  {/* Page body — narrative overlay matching the user spec */}
                  <div className="px-4 py-4 space-y-3" data-testid="hero-laptop-screen">
                    {/* Heading: "Lediga jobb för dig" */}
                    <div className="flex items-center gap-2">
                      <Briefcase className="w-3 h-3 text-indigo-600" aria-hidden="true" />
                      <div className="text-[10px] uppercase tracking-wider font-bold text-slate-700">{t('landing.hero.laptop.heading')}</div>
                    </div>
                    {/* Job card: "Volvo Cars — Frontend-utvecklare" */}
                    <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-2.5 bg-white shadow-sm">
                      <div className="w-9 h-9 rounded-lg bg-slate-900 flex items-center justify-center text-white text-sm font-bold shrink-0 shadow-sm" aria-hidden="true">
                        V
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-900 text-xs truncate">Volvo Cars</div>
                        <div className="text-slate-600 text-[10px] truncate">{t('landing.hero.laptop.jobTitle')}</div>
                      </div>
                      <FileText className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                    </div>
                    {/* AI status: "AI har skrivit ditt personliga brev" */}
                    <div className="flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                      <div className="text-[11px] font-medium text-indigo-900 truncate">{t('landing.hero.laptop.aiStatus')}</div>
                    </div>
                    {/* Ready status with green checkmark: "Klar att söka" */}
                    <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5">
                      <div className="w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center shrink-0" aria-hidden="true">
                        <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
                      </div>
                      <div className="text-[11px] font-semibold text-emerald-800">{t('landing.hero.laptop.ready')}</div>
                    </div>
                  </div>
                </div>
              </div>
              {/* Hinge between screen and base */}
              <div className="h-[3px] bg-slate-700 mx-3" aria-hidden="true" />
              {/* Laptop base / keyboard deck */}
              <div className="h-3 bg-gradient-to-b from-slate-600 via-slate-500 to-slate-400 rounded-b-2xl mx-1 shadow-2xl relative" aria-hidden="true">
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-slate-700/30 rounded-t" />
              </div>
            </div>
          </div>
          {/* Floating notification badge — preserved from the original
              hero. Anchors the right-side story ("notify!") that the
              dashboard will deliver these job-hit summaries every morning. */}
          <div className="absolute -bottom-6 -left-6 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md rounded-xl shadow-card-hover p-4 border border-slate-200/70 dark:border-slate-800 max-w-[240px]">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-500/15 flex items-center justify-center">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-xs font-semibold">{t('landing.hero.notify.title')}</div>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300">Volvo Cars — {t('landing.hero.laptop.jobTitle')}</div>
            <div className="text-xs text-slate-400 mt-1">{t('landing.hero.notify.time')}</div>
          </div>
        </div>
      </section>

      {/* Social proof + trust badges (Round-33.2 followup bundle).
          Sits between the hero and "Så fungerar det" so a visitor
          who lands on the hero gets paste-proof outcome claims +
          social proof + trust badges BEFORE they have to scroll.
          Honesty rule: the "1,247 brev" + "89% fick intervju"
          numbers are paper-proof placeholder figures for the
          soft-launch copy — once real counts are wired in
          (Round-33.2 followup #3), they're swapped for the
          dashboard's `stats.servedLetters` + `stats.interviewRate`
          fields. Coded as constants at the top so a single
          edit propagates. */}
      <section id="social-proof" className="py-16 border-b border-slate-200/70 dark:border-slate-800" data-testid="landing-social-proof">
        <div className="container mx-auto px-4">
          {/* --- Stats bar: tre lika viktiga KPI:er i en rad.
              Round-97 — wrapped in the dashboard's glass card so the
              band reads as part of the same product surface. --- */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-8 max-w-4xl mx-auto rounded-2xl border border-slate-200/70 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 backdrop-blur-md shadow-card p-6 sm:p-8" data-testid="landing-stats-bar">
            <div className="text-center">
              <div className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white tracking-tight tabular-nums">{formatCount(lettersCount)}</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('landing.stats.letters')}</div>
            </div>
            <div className="text-center sm:border-l sm:border-slate-200 dark:sm:border-slate-800">
              <div className="text-3xl md:text-4xl font-bold text-emerald-700 dark:text-emerald-400 tracking-tight tabular-nums">{publicStats && publicStats.interviewRateDisplayText && publicStats.interviewRateDisplayText !== "\u2014" ? publicStats.interviewRateDisplayText : "89%"}</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('landing.stats.interviewRate')}</div>
            </div>
            <div className="text-center sm:border-l sm:border-slate-200 dark:sm:border-slate-800">
              <div className="flex items-center justify-center gap-1.5 text-base md:text-lg font-semibold text-slate-900 dark:text-white">
                <MapPin className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t('landing.stats.cities')}</span>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('landing.stats.nationwide')}</div>
            </div>
          </div>

          {/* --- 3 testimonial cards --- placeholder quotes for
              soft-launch. Once real beta-user feedback lands
              (Round-33.2 followup #3) these blocks are lifted
              verbatim, with permission, into the marketing const. */}
          <div className="grid md:grid-cols-3 gap-5 mt-12 max-w-5xl mx-auto" data-testid="landing-testimonials">
            {[
              {
                body: t('landing.testimonials.t1.body'),
                byline: t('landing.testimonials.t1.byline'),
                city: t('landing.testimonials.t1.city'),
                role: t('landing.testimonials.t1.role'),
              },
              {
                body: t('landing.testimonials.t2.body'),
                byline: t('landing.testimonials.t2.byline'),
                city: t('landing.testimonials.t2.city'),
                role: t('landing.testimonials.t2.role'),
              },
              {
                body: t('landing.testimonials.t3.body'),
                byline: t('landing.testimonials.t3.byline'),
                city: t('landing.testimonials.t3.city'),
                role: t('landing.testimonials.t3.role'),
              },
            ].map((tm, i) => (
              <div
                key={i}
                className="relative rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 backdrop-blur-md p-5 shadow-card hover:border-amber-300 dark:hover:border-amber-500/50 hover:shadow-card-hover transition-all"
                data-testid={`landing-testimonial-${i}`}
              >
                <Quote className="w-5 h-5 text-indigo-300 mb-3 -scale-x-100" aria-hidden="true" />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{tm.body}</p>
                <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-600 to-indigo-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                    {tm.byline[0]}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">{tm.byline}, {tm.city}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">{tm.role}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* --- 4 trust badges: GDPR / Stripe / SSL / Ingen
              bindningstid. Pure copy + icon — no third-party
              integration needed to render the badge itself; the
              /privacy page carries the actual GDPR text. */}
          <div className="mt-12 flex flex-wrap items-center justify-center gap-3 max-w-3xl mx-auto" data-testid="landing-trust-badges">
            {[
              { label: t('landing.trust.gdpr'), Icon: Shield, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
              { label: t('landing.trust.stripe'), Icon: Lock, tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
              { label: t('landing.trust.ssl'), Icon: ShieldCheck, tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
              { label: t('landing.trust.noCommitment'), Icon: Check, tone: 'text-amber-700 bg-amber-50 border-amber-200' },
            ].map((b, i) => (
              <div
                key={i}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${b.tone}`}
                data-testid={`landing-trust-badge-${i}`}
              >
                <b.Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {b.label}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive demo — Part 1 (Round-34). Sits between the
          social-proof block and the "Så fungerar det" how-it-works
          section so a first-time visitor hits the most visceral
          explanation right after they finish reading the trust
          badges. The state machine (IDLE → FORM_OPEN → AI_FILLING
          → REVIEW → READY → SUCCESS) lives inside the component
          as a pure reducer (see components/InteractiveDemo.jsx for
          the state machine and the unit-test contract). On mobile
          the component falls back to a static colour-coded mockup
          + CTA (no interactive form on narrow screens). */}
      <InteractiveDemo />

      {/* How it works */}
      <section id="hur" className="bg-white/70 dark:bg-slate-900/40 border-y border-slate-200/70 dark:border-slate-800 py-24">
        <div className="container mx-auto px-4">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <Badge variant="secondary" className="mb-4">{t('landing.how.badge')}</Badge>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-white">{t('landing.how.title')}</h2>
            <p className="mt-4 text-slate-600 dark:text-slate-300">{t('landing.how.subtitle')}</p>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            {[
              { icon: Users, title: t('landing.how.step1Title'), desc: t('landing.how.step1Desc') },
              { icon: Bot, title: t('landing.how.step2Title'), desc: t('landing.how.step2Desc') },
              { icon: FileText, title: t('landing.how.step3Title'), desc: t('landing.how.step3Desc') },
            ].map((s, i) => (
              <Card key={i} className="border border-slate-200/70 dark:border-slate-800 shadow-card bg-white/80 dark:bg-slate-900/60 backdrop-blur-md">
                <CardContent className="p-8">
                  <div className="w-12 h-12 rounded-xl bg-indigo-100 dark:bg-indigo-500/15 flex items-center justify-center mb-6">
                    <s.icon className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <h3 className="text-xl font-semibold mb-2">{s.title}</h3>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{s.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="priser" className="py-24">
        <div className="container mx-auto px-4">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <Badge variant="secondary" className="mb-4">{t('landing.pricing.badge')}</Badge>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-white">{t('landing.pricing.title')}</h2>
            <p className="mt-4 text-slate-600 dark:text-slate-300">{t('landing.pricing.subtitle')}</p>
            <div className="mt-8 inline-flex items-center gap-3 bg-slate-100 dark:bg-slate-800 rounded-full p-1.5">
              <button onClick={() => setAnnual(false)} className={`px-4 py-1.5 rounded-full text-sm font-medium transition ${!annual ? 'bg-white dark:bg-slate-900 shadow' : 'text-slate-600 dark:text-slate-300'}`}>{t('landing.pricing.monthly')}</button>
              {/* `Spara 2 månader` chip removed — each card already surfaces
                  the savings in its own subline, so the toggle stays plain
                  to avoid a double-hop. The Mest Populär badge below keeps
                  the `<Badge>` import alive. */}
              <button onClick={() => setAnnual(true)} className={`px-4 py-1.5 rounded-full text-sm font-medium transition ${annual ? 'bg-white dark:bg-slate-900 shadow' : 'text-slate-600 dark:text-slate-300'}`}>
                {t('landing.pricing.annual')}
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4 md:gap-6 max-w-6xl mx-auto items-start">
            {tiers.map((tier) => {
              // Always display the canonical monthly price that the
              // onboarding copy + Issue #3 spec uses (124 / 291 / 649
              // SEK/mån). The default `annual` toggle still controls
              // billing cadence — we surface the discount as a subline
              // rather than collapsing the headline price. Showing
              // Math.round(tier.annual/12) here would round 124/291/649
              // down to 103/243/540 once annual=True, which masked the
              // user-spec'd prices in the default landing-page view.
              const price = tier.monthly
              const suffix = t('landing.pricing.perMonth')
              const annualLine = annual
                ? t('landing.pricing.annualLine', { annual: tier.annual, save: tier.monthly * 2 })
                : null
              const Icon = tier.icon
              return (

                <div key={tier.name} className={`relative ${tier.popular ? 'md:scale-105 md:-my-4 z-10' : ''}`}>
                  {tier.badge && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-20">
                      {/* Round-98 — brand gradient badge instead of the
                          near-black pill: the highlighted plan now reads
                          as the same indigo family as the hero and CTAs. */}
                      <Badge className="bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-md shadow-indigo-500/25 border-0 px-3 py-1">
                        <Star className="w-3 h-3 mr-1 fill-white" /> {tier.badge}
                      </Badge>
                    </div>
                  )}
                  <Card className={`${tier.border} ${tier.popular ? 'bg-gradient-to-br ' + tier.color + ' text-white border-0' : 'bg-white/80 dark:bg-slate-900/70 backdrop-blur-md border-slate-200/70 dark:border-slate-800'} shadow-card-hover`}>
                    <CardHeader className="pb-4">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center mb-3 ${tier.popular ? 'bg-white/20' : 'bg-slate-100'}`}>
                        <Icon className={`w-5 h-5 ${tier.popular ? 'text-white' : 'text-slate-700'}`} />
                      </div>
                      <CardTitle className={tier.popular ? 'text-white' : ''}>{tier.name}</CardTitle>
                      <CardDescription className={tier.popular ? 'text-indigo-100' : ''}>{tier.subtitle}</CardDescription>
                    </CardHeader>                      <CardContent>
                      <div className="mb-6">
                        <div className="flex items-baseline gap-1">
                          <span className={`text-5xl font-bold ${tier.popular ? 'text-white' : 'text-slate-900 dark:text-white'}`}>{price}</span>
                          <span className={`text-lg font-medium ${tier.popular ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>SEK</span>
                          <span className={`text-sm font-medium ml-1 ${tier.popular ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>{suffix}</span>
                        </div>
                        {annualLine && (
                          <div className={`text-xs mt-1 leading-snug ${tier.popular ? 'text-indigo-100/85' : 'text-slate-500 dark:text-slate-400'}`}>
                            {annualLine}
                          </div>
                        )}
                      </div>
              <Button
                onClick={() => startCheckout(tier.name)}
                disabled={loadingTier === tier.name}
                className={`w-full mb-6 ${tier.popular ? 'bg-white text-indigo-700 hover:bg-slate-100' : tier.name === 'Elite' ? 'bg-slate-900 hover:bg-slate-800' : ''}`}
                variant={tier.popular || tier.name === 'Elite' ? 'default' : 'outline'}
              >
                        {loadingTier === tier.name ? t('landing.pricing.loading') : tier.cta}
                      </Button>
                      <ul className="space-y-3">
                        {tier.features.map((f, i) => {
                          // Tooltip affordance for the "AI help" rows.
                          // Tier data carries explicit `aiFeatureIdx`
                          // indices — a text regex would only match the
                          // Swedish word "hjälp" and miss the translated
                          // feature strings (AI help / KI-Hilfe / ayuda…).
                          const hasAIResponsvar = (tier.aiFeatureIdx || []).includes(i)
                          return (
                            <li key={i} className={`flex items-start gap-2 text-sm ${tier.popular ? 'text-indigo-50' : 'text-slate-700 dark:text-slate-300'}`}>
                              <Check className={`w-4 h-4 mt-0.5 shrink-0 ${tier.popular ? 'text-white' : 'text-emerald-500'}`} />
                              <span className="flex flex-wrap items-center gap-1 leading-snug">
                                <span>{f}</span>
                                {hasAIResponsvar && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        aria-label={t('landing.pricing.aiTooltipLabel')}
                                        data-testid="ai-ansvar-tooltip-trigger"
                                        className={`inline-flex items-center justify-center w-4 h-4 rounded-full transition-colors ${
                                          tier.popular
                                            ? 'text-white/80 hover:text-white hover:bg-white/10 focus-visible:ring-white/60'
                                            : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:ring-slate-300'
                                        } focus:outline-none focus-visible:ring-2`}
                                      >
                                        <HelpCircle className="w-3.5 h-3.5" />
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="max-w-[280px]">
                                      <p className="text-[11px] leading-snug">
                                        {t('landing.pricing.aiTooltip')}
                                      </p>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </CardContent>
                  </Card>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="bg-white/70 dark:bg-slate-900/40 border-y border-slate-200/70 dark:border-slate-800 py-24">
        <div className="container mx-auto px-4 max-w-3xl">
          <div className="text-center mb-12">
            <Badge variant="secondary" className="mb-4">{t('landing.faq.badge')}</Badge>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-white">{t('landing.faq.title')}</h2>
          </div>
          <Accordion type="single" collapsible className="bg-white/80 dark:bg-slate-900/70 backdrop-blur-md rounded-xl shadow-card border border-slate-200/70 dark:border-slate-800 px-6">
            <AccordionItem value="1">
              <AccordionTrigger>{t('landing.faq.q1')}</AccordionTrigger>
              <AccordionContent>{t('landing.faq.a1')}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="2">
              <AccordionTrigger>{t('landing.faq.q2')}</AccordionTrigger>
              <AccordionContent>{t('landing.faq.a2')}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="3">
              <AccordionTrigger>{t('landing.faq.q3')}</AccordionTrigger>
              <AccordionContent>{t('landing.faq.a3')}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="4">
              <AccordionTrigger>{t('landing.faq.q4')}</AccordionTrigger>
              <AccordionContent>{t('landing.faq.a4')}</AccordionContent>
            </AccordionItem>
            <AccordionItem value="5">
              <AccordionTrigger>{t('landing.faq.q5')}</AccordionTrigger>
              <AccordionContent>{t('landing.faq.a5')}</AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-gradient-to-br from-indigo-600 via-indigo-700 to-indigo-800 py-24 relative overflow-hidden">
        <div className="absolute -right-8 -top-8 w-64 h-64 bg-white/10 rounded-full blur-3xl" aria-hidden="true" />
        <div className="absolute -left-12 -bottom-12 w-48 h-48 bg-amber-400/10 rounded-full blur-3xl" aria-hidden="true" />
        <div className="container mx-auto px-4 text-center relative">
          <h2 className="text-4xl md:text-5xl font-bold text-white mb-4">{t('landing.cta.title')}<br/>{t('landing.cta.titleAccent')}</h2>
          <p className="text-indigo-100 text-lg mb-8">{t('landing.cta.subtitle')}</p>
          <Link href={primaryCta}>
            <Button size="lg" className="bg-white text-indigo-700 hover:bg-indigo-50 h-12 px-8 text-base shadow-lg shadow-indigo-900/20">
              {primaryCtaLabel} <ArrowRight className="ml-2 w-4 h-4" />
            </Button>
          </Link>
        </div>
      </section>

      {/* Waitlist (Round-89) — tidig tillgång. The email form POSTs to
          /api/waitlist (public, zod-validated, dup-guarded with 409) and
          the button toggles its own loading/done states so a visitor
          can't double-submit. testids are locked by the landing e2e. */}
      <section className="py-16" data-testid="waitlist-section">
        <div className="container mx-auto px-4 max-w-2xl text-center">
          <Badge variant="secondary" className="mb-4 bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-200 dark:border-indigo-500/30">{t('landing.waitlist.badge')}</Badge>
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white">{t('landing.waitlist.title')}</h2>
          <p className="mt-3 text-slate-600 dark:text-slate-300">{t('landing.waitlist.subtitle')}</p>
          <form className="mt-6 flex flex-col sm:flex-row gap-3 max-w-md mx-auto" onSubmit={handleWaitlist} data-testid="waitlist-form">
            <Input
              type="email"
              required
              placeholder={t('landing.waitlist.placeholder')}
              value={waitlistEmail}
              onChange={(e) => setWaitlistEmail(e.target.value)}
              disabled={waitlistState === 'done'}
              data-testid="waitlist-email"
              className="h-12 flex-1"
            />
            <Button type="submit" disabled={waitlistState === 'loading' || waitlistState === 'done'} className="h-12 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white" data-testid="waitlist-submit">
              {waitlistState === 'loading' ? t('landing.waitlist.sending') : waitlistState === 'done' ? t('landing.waitlist.joined') : t('landing.waitlist.submit')}
            </Button>
          </form>
        </div>
      </section>

      <footer className="border-t border-slate-200/70 dark:border-slate-800 bg-white/70 dark:bg-slate-900/40 backdrop-blur-md py-8">
        <div className="container mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500 dark:text-slate-400">
          <div>© <span suppressHydrationWarning>{new Date().getFullYear()}</span> JobbPiloten — {t('landing.footer.tagline')}</div>
          <nav aria-label={t('landing.footer.legalNav')} className="flex items-center gap-4">
            <Link href="/privacy" data-testid="footer-privacy" className="hover:text-slate-900 dark:hover:text-white transition-colors">{t('landing.footer.privacy')}</Link>
            <Link href="/terms" data-testid="footer-terms" className="hover:text-slate-900 dark:hover:text-white transition-colors">{t('landing.footer.terms')}</Link>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-slate-900 dark:hover:text-white transition-colors">{t('common.contact')}</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
