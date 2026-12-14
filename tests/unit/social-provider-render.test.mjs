// tests/unit/social-provider-render.test.mjs
//
// 2026-08-02 — locks the Clerk social-provider rendering contract
// (the "Google login missing" report). Root cause analysis:
//   1. The Clerk instance behind the publishable key in .env is
//      `national-swift-78.clerk.accounts.dev` (verified via the
//      Frontend API: `identification_strategies: ["oauth_google"]`,
//      `first_factors: ["oauth_google", "ticket"]` — Google is the
//      ONLY enabled sign-in strategy).
//   2. The app renders Clerk's stock <SignIn /> / <SignUp />
//      components with NO appearance/flag that could hide social
//      buttons (verified below).
//   3. middleware.js marks `/sign-in(.*)` and `/sign-up(.*)` as
//      public, so the OAuth callback is never blocked.
//   ⇒ The button renders whenever a real key is inlined (also
//     verified: the publishable key is present in the client chunks).
//   The historical breakage came from the blocklisted broken key
//   (`pk_test_ZXRlcm5hbC1waWthLTY0`, see lib/clerk-config.js) which
//   degraded the app to DEMO mode → the demo card replaced Clerk's
//   SignIn → no Google button.
//
// These structural locks prevent a future refactor from suppressing
// social providers or blocking the auth routes.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SIGN_IN = readFileSync('app/sign-in/[[...sign-in]]/page.js', 'utf8')
const SIGN_UP = readFileSync('app/sign-up/[[...sign-up]]/page.js', 'utf8')
const PROVIDERS = readFileSync('app/providers.js', 'utf8')
const MIDDLEWARE = readFileSync('middleware.js', 'utf8')
const CLERK_CONFIG = readFileSync('lib/clerk-config.js', 'utf8')

test('sign-in page renders path-routed Clerk SignIn when configured', () => {
  assert.match(SIGN_IN, /const useClerk = isClerkConfigured\(\)/, 'must choose auth mode synchronously')
  assert.match(SIGN_IN, /<ClerkSignIn[\s\S]*?path="\/sign-in"[\s\S]*?routing="path"/, 'must render Clerk SignIn at its explicit path')
  assert.match(SIGN_IN, /\?\s*\([\s\S]{0,250}?<ClerkSignIn[\s\S]{0,700}?\)\s*:\s*\([\s\S]{0,400}?auth\.signIn\.demoTitle/, 'demo form must only render when Clerk is unconfigured')
})

test('sign-up page renders path-routed Clerk SignUp and never downgrades configured auth to demo', () => {
  assert.match(SIGN_UP, /const useClerk = isClerkConfigured\(\)/, 'must choose auth mode synchronously')
  assert.match(SIGN_UP, /<ClerkSignUp[\s\S]*?path="\/sign-up"[\s\S]*?routing="path"/, 'must render Clerk SignUp at its explicit path')
  assert.match(SIGN_UP, /\?\s*\([\s\S]{0,250}?<ClerkSignUp[\s\S]{0,700}?\)\s*:\s*\([\s\S]{0,400}?auth\.signUp\.demoTitle/, 'demo form must only render when Clerk is unconfigured')
  assert.match(SIGN_UP, /setDemoSessionCookie\(demoUser\.id\)/, 'demo sign-up must use the shared session-cookie settings')
})

test('no appearance/flag hides social provider buttons on sign-in/sign-up', () => {
  // Clerk hides social buttons only via explicit appearance flags
  // (e.g. `socialButtons: { show: false }`) or a custom layout. The
  // app passes only rootBox/card element styles — assert neither
  // page references any social-button suppression API.
  assert.doesNotMatch(SIGN_IN, /socialButtons/i, 'sign-in must not suppress social buttons')
  assert.doesNotMatch(SIGN_UP, /socialButtons/i, 'sign-up must not suppress social buttons')
})

test('ClerkProvider wires the standard signInUrl/signUpUrl (custom pages)', () => {
  assert.match(PROVIDERS, /signInUrl=/, 'ClerkProvider must set signInUrl')
  assert.match(PROVIDERS, /signUpUrl=/, 'ClerkProvider must set signUpUrl')
})

test('middleware keeps /sign-in and /sign-up (incl. OAuth callback) public', () => {
  assert.match(MIDDLEWARE, /'\/sign-in\(\.\*\)'/, 'sign-in routes must be public in the matcher')
  assert.match(MIDDLEWARE, /'\/sign-up\(\.\*\)'/, 'sign-up routes must be public in the matcher')
})

test('clerk-config still blocks the known-broken key that caused demo-mode fallback', () => {
  // This is the historical root cause: the broken `eternal-pika-64`
  // key was rejected → demo mode → no Google button. Lock the
  // blocklist entry so a stale .env can never silently re-degrade.
  assert.match(CLERK_CONFIG, /eternal-pika-64/, 'known-broken Clerk key prefix must stay blocklisted')
})
