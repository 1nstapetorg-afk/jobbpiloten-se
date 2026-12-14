// lib/i18n/server.js — server-only locale resolution helpers.
//
// Server Components cannot use the client `useI18n()` hook, so they resolve
// the locale straight from the request. The priority order MUST stay the same
// everywhere (see resolveLocale in ./config.js): NEXT_LOCALE cookie (explicit
// user choice) → Accept-Language header (browser preference) → Swedish.
//
// Before this helper existed the root layout honoured Accept-Language while
// /terms, /privacy and /legal/cookies only read the cookie. An English-speaking
// visitor who had never touched the language switcher got `<html lang="en">`
// wrapped around Swedish legal prose — inconsistent for screen readers, search
// engines and for the visitor.
//
// NEVER import this from a `'use client'` module: `next/headers` is server-only.

import { cookies, headers } from 'next/headers'
import { LOCALE_COOKIE, resolveLocale } from './config'

/**
 * Resolve the locale for the current request (cookie → Accept-Language → sv).
 *
 * @returns {Promise<string>} a supported locale code
 */
export async function getRequestLocale() {
  const cookieStore = await cookies()
  const headerStore = await headers()
  return resolveLocale({
    cookieValue: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerStore.get('accept-language'),
  })
}
