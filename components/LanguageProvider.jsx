'use client'

// components/LanguageProvider.jsx — React context that carries the
// active locale through the tree and exposes t()/setLocale().
//
// Persistence contract:
//   • Choice is written to the NEXT_LOCALE cookie (1-year TTL, SameSite
//     Lax, path /) — the server layout (app/layout.js) reads it to SSR
//     the correct <html lang> and to serve the right initial strings.
//   • localStorage 'jobbpiloten-locale' as a backup — survives cookie
//     clearing in private mode, and lets the client re-sync the cookie
//     if it was wiped between visits.
//
// Initial value: passed down from the server layout (which read the
// cookie / Accept-Language header). This avoids the classic i18n
// hydration flash — SSR markup and first client render agree.
// On mount we double-check localStorage in case the cookie is missing
// but the user chose a language before (only re-renders when it
// actually differs, so hydration stays clean).

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { DEFAULT_LOCALE, LOCALE_COOKIE, normalizeLocale } from '@/lib/i18n/config'
import { createTranslator } from '@/lib/i18n/translate'

const STORAGE_KEY = 'jobbpiloten-locale'

const I18nContext = createContext({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key, vars) => key,
})

export function LanguageProvider({ initialLocale, children }) {
  const [locale, setLocaleState] = useState(() => normalizeLocale(initialLocale) || DEFAULT_LOCALE)

  // Client-side reconciliation: localStorage holds the user's explicit
  // choice even if the cookie was cleared. Only act when it differs
  // from the SSR'd locale so we don't force an extra render on every
  // page load.
  useEffect(() => {
    try {
      const stored = normalizeLocale(localStorage.getItem(STORAGE_KEY))
      if (stored && stored !== locale) setLocaleState(stored)
    } catch (_) { /* storage unavailable — cookie value stands */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setLocale = useCallback((next) => {
    const code = normalizeLocale(next)
    if (!code) return
    setLocaleState(code)
    try {
      localStorage.setItem(STORAGE_KEY, code)
    } catch (_) { /* best effort */ }
    // 1-year cookie so the server can SSR the right locale next visit.
    document.cookie = `${LOCALE_COOKIE}=${code}; path=/; max-age=31536000; SameSite=Lax`
    // Keep <html lang> in sync for screen readers, font shaping and
    // browser translation prompts. Both supported locales (sv, en) are
    // left-to-right, so `dir` stays 'ltr'. Adding an RTL locale later
    // means restoring a per-locale direction lookup here.
    if (typeof document !== 'undefined') {
      document.documentElement.lang = code
      document.documentElement.dir = 'ltr'
    }
  }, [])

  // Translator is memoized per locale — pages call t('...') on every
  // render and a fresh closure each time would defeat React memoization
  // of children that depend on t identity.
  const t = useMemo(() => createTranslator(locale), [locale])

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** Primary hook for pages/components: const { t, locale, setLocale } = useI18n() */
export function useI18n() {
  return useContext(I18nContext)
}

/** Shorthand for the common case: const t = useT() */
export function useT() {
  return useContext(I18nContext).t
}
