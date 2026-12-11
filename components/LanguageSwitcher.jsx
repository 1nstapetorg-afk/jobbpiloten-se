'use client'

// components/LanguageSwitcher.jsx — globe dropdown that lists every
// supported language in its own native name + flag.
//
// Two placements (controlled via the `variant` prop):
//   • 'nav'    — compact trigger for the landing navbar / auth pages.
//   • 'menu'   — plain row that lives INSIDE an existing dropdown
//                (used in UserMenu so the account menu gains a
//                language section without a second popover).
//
// Selection calls setLocale() from LanguageProvider — which persists
// to cookie + localStorage and flips <html lang/dir> immediately, so
// every t() consumer re-renders in the new language without a reload.
// For a language switch we DO force a soft navigation refresh so
// server-rendered fragments (metadata etc.) catch up — see below.

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Globe, Check } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/components/LanguageProvider'
import { LOCALE_FLAGS, LOCALE_NAMES, SUPPORTED_LOCALES } from '@/lib/i18n/config'

export default function LanguageSwitcher({ variant = 'nav', className = '' }) {
  const { locale, setLocale, t } = useI18n()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const choose = (code) => {
    if (code === locale) return
    setLocale(code)
    // Re-run the current route's server components so any
    // server-rendered copy (metadata, RSC payloads) matches the new
    // locale. The cookie is already set, so the refreshed RSC tree is
    // resolved against it. Preserve the current query so campaign,
    // checkout-tier and in-page state params survive a locale change.
    const query = searchParams.toString()
    router.replace(query ? `${pathname || '/'}?${query}` : pathname || '/')
  }

  const label = t('language.switcherLabel')

  if (variant === 'menu') {
    // Compact section for inside UserMenu's dropdown — label + the
    // six-most-relevant list, current one check-marked.
    return (
      <div className="py-1" data-testid="language-switcher-menu">
        <div className="px-2 pb-1.5 text-xs font-medium text-slate-400 uppercase tracking-wide">
          {label}
        </div>
        {SUPPORTED_LOCALES.map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => choose(code)}
            data-testid={`language-option-${code}`}
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:bg-slate-100"
          >
            <span aria-hidden="true" className="text-base leading-none">{LOCALE_FLAGS[code]}</span>
            <span className="flex-1 text-left">{LOCALE_NAMES[code]}</span>
            {code === locale && <Check className="w-4 h-4 text-indigo-600" aria-hidden="true" />}
            {code === locale && <span className="sr-only">✓</span>}
          </button>
        ))}
      </div>
    )
  }

  // 'nav' variant — globe trigger + dropdown, works in light/dark navs.
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          suppressHydrationWarning
          data-testid="language-switcher"
          aria-label={label}
          title={label}
          className={
            className ||
            'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 px-3 py-1.5 text-sm text-slate-700 backdrop-blur transition-colors hover:bg-white hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400'
          }
        >
          <Globe className="w-4 h-4" aria-hidden="true" />
          <span aria-hidden="true">{LOCALE_FLAGS[locale]}</span>
          <span className="hidden sm:inline">{LOCALE_NAMES[locale]}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="font-semibold text-slate-500 text-xs uppercase tracking-wide">
          {label}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {SUPPORTED_LOCALES.map((code) => (
          <DropdownMenuItem
            key={code}
            onSelect={() => choose(code)}
            data-testid={`language-option-${code}`}
            className="gap-2"
          >
            <span aria-hidden="true" className="text-base leading-none">{LOCALE_FLAGS[code]}</span>
            <span className="flex-1">{LOCALE_NAMES[code]}</span>
            {code === locale && <Check className="w-4 h-4 text-indigo-600" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
