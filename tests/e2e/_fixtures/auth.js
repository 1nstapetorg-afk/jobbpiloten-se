import { test as base } from '@playwright/test'
import { seedDemoUser } from '../_helpers/seedDemoUser'

// Round-100 — console-error gate allowlist. Entries are exact substrings
// of the console message text. Empty at introduction: any console.error
// in a test fails it until root-caused or explicitly justified here.
// Each entry MUST carry a comment naming why the noise is benign and
// why it cannot occur in production or mask a real product error.
const CONSOLE_ERROR_ALLOWLIST = [
  // (empty at introduction — add with justification only)
]

function isAllowlistedConsoleError(text) {
  return CONSOLE_ERROR_ALLOWLIST.some((entry) => text.includes(entry))
}

// Round-102 — expected negative-path HTTP responses.
//
// Some tests deliberately provoke an HTTP 400/404 and assert both the
// status and the user-facing result. The browser itself then logs
// "Failed to load resource: the server responded with a status of N",
// which the console gate would report as an application error. A test
// declares that ONE expected response here. Nothing else changes:
//   • only the browser resource-load message is excused — never an
//     application console.error, never a pageerror;
//   • the URL path and the exact status must both match the
//     declaration, so an unexpected 404/400 (any other status on the
//     same path, or the same status on another path) stays fatal;
//   • connection failures (net::ERR_*) carry no status and are never
//     excused;
//   • the registry is per test (keyed by the per-test context).
// CONSOLE_ERROR_ALLOWLIST is NOT touched by this mechanism.
const expectedHttpErrors = new WeakMap() // context -> [{ pathname, search, status }]
const RESOURCE_ERROR_TEXT = /^Failed to load resource: the server responded with a status of (\d{3})\b/

function splitUrl(value) {
  try {
    const parsed = new URL(value, 'http://placeholder.invalid')
    return { pathname: parsed.pathname, search: parsed.search }
  } catch (_) {
    return { pathname: String(value), search: '' }
  }
}

/**
 * Declare one HTTP error response that this test provokes on purpose.
 *
 *   expectHttpError(context, { url: '/api/upload-cv', status: 400 })
 *
 * The test must still assert the HTTP result and the UI behaviour
 * itself. Call it before (or after) the request; the gate runs at the
 * end of the test.
 */
export function expectHttpError(context, { url, status } = {}) {
  if (!context) {
    throw new Error('expectHttpError() needs the per-test `context` fixture')
  }
  if (typeof url !== 'string' || !url.startsWith('/')) {
    throw new Error("expectHttpError(): `url` must be a path starting with '/'")
  }
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    throw new Error('expectHttpError(): `status` must be an HTTP error status (400-599)')
  }
  const list = expectedHttpErrors.get(context) || []
  const { pathname, search } = splitUrl(url)
  list.push({ pathname, search, status })
  expectedHttpErrors.set(context, list)
}

function isExpectedHttpError(context, entry) {
  if (entry.kind !== 'console.error') return false
  const match = RESOURCE_ERROR_TEXT.exec(entry.text)
  if (!match) return false
  const status = Number(match[1])
  if (!entry.url) return false
  const actual = splitUrl(entry.url)
  const declared = expectedHttpErrors.get(context) || []
  return declared.some((expected) => {
    if (expected.status !== status) return false
    if (expected.pathname !== actual.pathname) return false
    // A declaration without a query string pins the path only;
    // requests that carry run-unique query values (e.g. a generated
    // ?jobId=) can then still be declared exactly.
    return expected.search ? expected.search === actual.search : true
  })
}

/**
 * Demo-mode auth fixture.
 *
 * JobbPiloten's API supports a demo-cookie fallback when Clerk keys are
 * absent (see lib/auth.js → getDemoUserId). We seed the cookie at the
 * browser-context level so every test starts already "authenticated"
 * without going through Clerk's hosted sign-in form.
 *
 * Round-13 expansion: extended-auth/page.js uses `useUser()` which reads
 * the user from `localStorage.demoUser` (not the cookie — the cookie is
 * only read server-side via requireAuth). The "happy-path: signed-in
 * user short-circuits to DONE without showing the sign-in block"
 * extension-auth spec expected the bridge to mint on first paint,
 * but without a localStorage seed the page rendered the SIGN_IN block
 * and waited 15 s before timing out. We now seed `localStorage.demoUser`
 * via `context.addInitScript` so EVERY page that opens under this
 * fixture starts with the demo user already authenticated client-side.
 *
 * The spec that EXPLICITLY removes localStorage.demoUser to force the
 * SIGN_IN path (extension-auth-handshake.spec.js — the demo-mode
 * Clicks-the-button test) still works: the per-test removal overrides
 * the init-script seed on the next reload.
 *
 * Round-30 per-worker fixture migration: each Playwright worker had its
 * own OS process and got `TEST_PARALLEL_INDEX` = '0', '1', '2', ...
 * auto-set. We derived `DEMO_CLERK_ID = "demo-user-001-w${idx}"` so
 * destructive tests (GDPR account-delete in tests/e2e/settings.spec.js)
 * only wiped their own per-worker row. Default to '0' for `workers: 1`
 * runs (the legacy baseline) so the lite path still worked as
 * `demo-user-001-w0`.
 *
 * Round-31 PER-TEST FIXTURE MIGRATION (this round): the per-WORKER
 * isolation was insufficient — within a worker, parallel tests still
 * shared the same clerkId, so fullyParallel: true (or any local
 * `workers ≥ 2` run that incidentally routed parallel tests into
 * the same worker) could cascade-fail GDPR destructive ops.
 * Fix: derive the clerkId from `testInfo.workerIndex` +
 * `hash(testInfo.title)` at fixture-call time (per-TEST, NOT
 * module-load). Using `testInfo.title` hash instead of
 * `testInfo.parallelIndex` because:
 *   • parallelIndex is NOT stable across re-runs of the same test
 *     command (Playwright's partition algorithm shuffles which
 *     worker handles which test). tests that depended on persisted
 *     state across runs would misbehave.
 *   • title hash IS stable: same test title always yields same
 *     clerkId across runs and across worker pool sizes
 *     (`workers: 1` ↔ `workers: 4`).
 *   • Collisions are 1/2^32 by birthday paradox — practically
 *     impossible for the current ~30-test suite.
 * Format: `demo-user-001-w${workerIdx}-h${titleHash}`.
 *
 * With per-test clerkIds, `fullyParallel: true` is now safe (Round-31
 * flips it back from Round-30's `false` belt-and-braces setting).
 * Different parallel tests within the SAME worker now have different
 * `-h${hash}` suffixes, so the GDPR destructive test in
 * tests/e2e/settings.spec.js wipes only its OWN per-test row and
 * does not cascade to read-only parallel siblings. The TODO marker
 * in tests/e2e/settings.spec.js is resolved.
 *
 * The lib/auth-cookie.js builder tests still pass literals like
 * 'demo-user-001' directly because they exercise the
 * `setDemoSessionCookie()` helper for the manual demo-button flow
 * (sign-in / sign-up / onboarding), NOT the e2e fixture path. The
 * `walkthrough.mjs` script also uses the literal — it's a manual
 * smoke script, not a fixture.
 *
 * Usage:
 *   import { test, expect } from './_fixtures/auth'
 *   test('...', async ({ page }) => { ... })
 */

// Round-31: title hash for stable per-test clerkIds. NOT a crypto
// hash — just a 32-bit FNV-1a-style integer hash. Determinism is
// what we need (same title → same hash across runs and platform),
// NOT collision resistance. The cookie value passes through
// decodeURIComponent in lib/auth.js → getDemoUserId, so plain
// ASCII integers (no special chars) are key-safe. Function
// declaration (vs arrow) for source-grep boundary consistency
// with isStrict() in seedDemoUser.js.
//
// Round-31.1 polish (code-review minor #2): non-zero FNV offset
// basis (`0x811c9dc5`) so an empty-title test never collides on
// `h0`. Playwright titles are non-empty in practice, but a defensive
// non-zero seed eliminates the footgun entirely. The empty-title
// case is mathematically still possible (e.g. a future maintainer
// who uses an anonymous `test(' ')`) and a single zero-output
// collision would silently share the same Mongo doc across the
// whole suite — bad blast radius.
function hashTestTitle(title) {
  let h = 0x811c9dc5  // FNV-1a offset basis
  for (let i = 0; i < title.length; i++) {
    h = (h ^ title.charCodeAt(i)) | 0
    // FNV-1a prime multiplier, mod 2^32 via `| 0`.
    h = Math.imul(h, 0x01000193) | 0
  }
  // Math.abs to keep the result positive so the final id never
  // has a negative sign in the suffix (cosmetic; the cookie
  // regex captures either way, but a positive int is cleaner).
  return Math.abs(h)
}

export const test = base.extend({
  context: async ({ context, baseURL }, use, testInfo) => {
    // Round-31: per-test clerkId. workerIndex is stable per-worker
    // (process-level). titleHash is stable per-test (deterministic
    // across re-runs + worker pool sizes). Both feed into the
    // final id so logs can tell which worker + which test.
    //
    // ?? fallbacks for non-Playwright invocations (e.g. a future
    // script that imports this file outside the test runner).
    const workerIdx = testInfo.workerIndex ?? 0
    const titleHash = hashTestTitle(testInfo.title)
    const demoClerkId = `demo-user-001-w${workerIdx}-h${titleHash}`
    // Cookie origin follows `baseURL` (127.0.0.1 by default) instead of a
    // hard-coded 'localhost' domain: Playwright's apiRequestContext and the
    // browser must both send this cookie, and a domain-fixed cookie silently
    // stops matching the moment the harness host changes.
    await context.addCookies([
      {
        name: 'demoUserId',
        value: demoClerkId,
        url: baseURL,
        httpOnly: false,
        sameSite: 'Lax',
      },
    ])
    // Seed localStorage.demoUser at every page's document_start so
    // client-side useUser() returns the demo user immediately. The
    // initScript runs BEFORE the React mount, so useState/init-effect
    // captures the seeded value on first render — same observable
    // shape as a real Clerk-or-demo user. Shape mirrors the object
    // sign-in/page.js writes when the demo button is clicked.
    //
    // Round-30: thread the per-worker clerkId through `addInitScript`'s
    // arg slot rather than via closure. Playwright runs the init
    // function in the BROWSER realm — closure variables from the
    // Node scope serialize as `undefined` (the function is stringified
    // and eval'd in the page). The arg parameter is the supported
    // cross-realm escape hatch and avoids the silent "employee id is
    // undefined in the browser" trap that the Round-30 thinker flagged.
    // Round-31: now thread the PER-TEST clerkId (the bound variable
    // `demoClerkId` from above is captured into the fixture closure
    // but ONLY as the arg — the function source itself does NOT
    // close over it).
    await context.addInitScript((clerkId) => {
      try {
        window.localStorage.setItem(
          'demoUser',
          JSON.stringify({
            id: clerkId,
            firstName: 'Demo',
            lastName: 'Användare',
            fullName: 'Demo Användare',
            primaryEmailAddress: { emailAddress: 'demo@jobbpiloten.se' },
            emailAddresses: [
              { emailAddress: 'demo@jobbpiloten.se', id: 'demo-email-1' },
            ],
            imageUrl: null,
            createdAt: new Date().toISOString(),
          }),
        )
      } catch (_) {
        // Older browsers / privacy modes that throw on localStorage
        // access — fall through. Server-side cookie is still set so
        // the API routes still auth the request; only client-side
        // useUser() would render without a user.
      }
      // Round-99 — Clerk-configured non-production. The suite runs
      // against an .env that may carry REAL Clerk keys (the local
      // dev secret), so `useUser()` takes the Clerk branch and,
      // with no Clerk session in the test context, reports the user
      // as signed out. Every spec that asserts the signed-in demo
      // identity (extension-auth-handshake, dashboard-auto-sync,
      // env-aware-dashboard-url, …) then renders the SIGN_IN block.
      // Seed the explicit demo flag that the "Logga in som
      // demo-användare" button sets (hooks/useAuth.js →
      // FORCE_DEMO_KEY) so the client resolves the seeded
      // localStorage.demoUser exactly as it does for a demo-mode
      // .env. Production ignores the flag and a real Clerk session
      // still wins, so this only affects non-production runs.
      try {
        window.localStorage.setItem('jobbpiloten_forceDemo', '1')
      } catch (_) {
        // privacy-mode localStorage throw — Clerk-configured runs
        // may then see the signed-out branch; the seed cookie still
        // authenticates the API routes.
      }
      // Round-84: seed the cookie-consent dismissal too so the fixed
      // bottom CookieConsent banner never renders under the fixture
      // and intercepts clicks on bottom-of-page controls (the GDPR
      // delete section on /settings). Any non-null value suppresses
      // the banner (components/CookieConsent.jsx reads the key
      // directly); 'all' mirrors the "Acceptera alla" choice.
      try {
        window.localStorage.setItem('jobbpiloten-cookie-consent', 'all')
      } catch (_) {
        // privacy-mode localStorage throw — banner may render; the
        // affected spec dismisses it defensively.
      }
    }, demoClerkId)

    // Round-15: seed demo profile + 12 sample apps before specs.
    // Round-24 (seedDemoUser extraction) — the inline try/catch dance
    // moved to tests/e2e/_helpers/seedDemoUser.js so any spec that
    // needs the canonical Swedish-form seed can import + call it
    // directly. The helper preserves the exact CI-throw vs local-
    // warn semantics the fixture used to inline here. Call site +
    // commit history (cc91a77) live in the helper.
    // throws on CI, warns-and-continues locally — do NOT wrap in
    // an outer try/catch (would swallow CI failures and let them
    // surface as 20 s timeouts downstream instead of a clear error).
    //
    // Round-31 note: seedDemoUser reads the active clerkId via
    // /api/profile (Round-30 verify step) so the warning copy will
    // surface the actual per-test id (`demo-user-001-w${i}-h${hash}`)
    // for whichever test just seeded.
    await seedDemoUser(context)

    // Round-100 — console-error gate. Attach listeners to every page
    // in this (per-test) context BEFORE yielding to the test body, so
    // any console message at error level — and any uncaught pageerror,
    // which by definition is also a product bug — is recorded and
    // asserted empty after the test. `context.on('page')` covers pages
    // the test fixture creates after this point; the pages() sweep
    // covers any page that already exists. The context is per-test
    // (Playwright default), so the bag never leaks across tests.
    const consoleBag = { errors: [] }
    const attachConsoleGate = (page) => {
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return
        const text = msg.text()
        if (isAllowlistedConsoleError(text)) return
        consoleBag.errors.push({
          kind: 'console.error',
          text,
          url: msg.location()?.url || '',
        })
      })
      page.on('pageerror', (err) => {
        const text = err && err.message ? err.message : String(err)
        if (isAllowlistedConsoleError(text)) return
        consoleBag.errors.push({ kind: 'pageerror', text, url: '' })
      })
    }
    context.on('page', attachConsoleGate)
    for (const existing of context.pages()) attachConsoleGate(existing)

    await use(context)

    // Round-100 — console-error gate assertion. Runs after the test
    // body, before Playwright tears the context down. A non-empty bag
    // fails the test with every offending message listed; root-cause
    // the product/test code rather than widening the allowlist.
    const unexpected = consoleBag.errors.filter(
      (entry) => !isExpectedHttpError(context, entry),
    )
    if (unexpected.length > 0) {
      throw new Error(
        'console-error gate: expected zero page console errors\n' +
          unexpected.map((e, i) => `  ${i + 1}. ${e.kind}: ${e.text}`).join('\n')
      )
    }
  },
})

export { expect } from '@playwright/test'
