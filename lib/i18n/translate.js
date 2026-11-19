// lib/i18n/translate.js — dictionary loading + the t() implementation.
//
// Fallback chain for a missing key:
//   active locale → Swedish (source language, always complete) → the
//   key itself (visible + greppable instead of rendering blank).
//
// Interpolation: any {token} in a string is replaced from the vars
// object: t('dashboard.appliedCount', { n: 12 }) on
// 'Du har skickat {n} ansökningar' → 'Du har skickat 12 ansökningar'.

import sv from './locales/sv'
import en from './locales/en'

// Eager map (not lazy import): dictionaries are plain data and the
// whole set is a few tens of KB uncompressed — one bundle split is
// cheaper than locale-code juggling at runtime.
const DICTIONARIES = { sv, en }

/** Dot-path lookup: lookup(dict, 'landing.hero.title'). */
function lookup(dict, path) {
  if (!dict) return undefined
  let node = dict
  for (const part of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined
    node = node[part]
  }
  return typeof node === 'string' ? node : undefined
}

const INTERPOLATION_RE = /\{(\w+)\}/g

function interpolate(str, vars) {
  if (!vars) return str
  return str.replace(INTERPOLATION_RE, (whole, name) =>
    vars[name] != null ? String(vars[name]) : whole
  )
}

/**
 * Build a translator bound to a locale. Returns t(path, vars) → string.
 * Used by LanguageProvider; exported for tests / non-React callers.
 */
export function createTranslator(locale) {
  const dict = DICTIONARIES[locale] || DICTIONARIES.sv
  return function t(path, vars) {
    const raw = lookup(dict, path) ?? lookup(DICTIONARIES.sv, path) ?? path
    return interpolate(raw, vars)
  }
}

/** Exposed for tests and tooling — not for UI code. */
export function getDictionary(locale) {
  return DICTIONARIES[locale] || DICTIONARIES.sv
}
