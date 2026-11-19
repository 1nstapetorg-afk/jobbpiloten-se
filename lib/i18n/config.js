// lib/i18n/config.js — central language configuration for JobbPiloten.
//
// The app is a Swedish-first product, so 'sv' is the default locale and
// the fallback for every untranslated key (see lib/i18n/translate.js).
// Adding a language = add its code here + a dictionary file in
// lib/i18n/locales/<code>.js — no other wiring needed.

export const DEFAULT_LOCALE = 'sv'

// Cookie name read by the server layout (app/layout.js) to SSR the
// right <html lang> and by LanguageProvider on the client. Standard
// NEXT_LOCALE convention (also understood by most CDNs / proxies).
export const LOCALE_COOKIE = 'NEXT_LOCALE'

export const SUPPORTED_LOCALES = ['sv', 'en']

// Native names — always shown in the switcher's own language so a
// visitor can find their language regardless of the current locale.
export const LOCALE_NAMES = {
  sv: 'Svenska',
  en: 'English',
}

// Emoji flags for the switcher rows (decorative; screen readers get
// the native language name only).
export const LOCALE_FLAGS = {
  sv: '🇸🇪',
  en: '🇬🇧',
}

/**
 * Normalize a raw value (cookie value, navigator.language, header
 * segment) into a supported locale code, or null when unusable.
 * Matches on the primary subtag: 'en-GB' → 'en', 'sv' → 'sv',
 * 'de_CH' → 'de'. Unknown languages (e.g. 'ja') → null.
 */
export function normalizeLocale(input) {
  if (!input || typeof input !== 'string') return null
  const base = input.toLowerCase().split(/[-_]/)[0]
  return SUPPORTED_LOCALES.includes(base) ? base : null
}

/**
 * Resolve the best locale from (in priority order):
 *   1. an explicit user choice (cookie)
 *   2. the Accept-Language header (browser preference — this is what
 *      makes an English browser see the English site on first visit)
 *   3. the Swedish default
 */
export function resolveLocale({ cookieValue, acceptLanguage } = {}) {
  return (
    normalizeLocale(cookieValue) ||
    matchAcceptLanguage(acceptLanguage) ||
    DEFAULT_LOCALE
  )
}

/** Parse an Accept-Language header into the first supported locale. */
export function matchAcceptLanguage(header) {
  if (!header || typeof header !== 'string') return null
  const parsed = header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';')
      const qParam = params.find((p) => p.trim().startsWith('q='))
      const q = qParam ? parseFloat(qParam.split('=')[1]) : 1
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0 }
    })
    .filter((e) => e.tag && e.q > 0)
    .sort((a, b) => b.q - a.q)

  for (const { tag } of parsed) {
    const match = normalizeLocale(tag)
    if (match) return match
  }
  return null
}
