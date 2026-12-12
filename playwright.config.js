import { defineConfig, devices } from '@playwright/test'

// The harness addresses the server as 127.0.0.1, NOT localhost. `next dev`
// binds 0.0.0.0 (IPv4-only), while Node 17+ resolves `localhost` in the OS's
// "verbatim" order — ::1 first on hosts whose /etc/hosts lists the IPv6
// loopback first. Playwright's apiRequestContext does not fall back to the
// IPv4 answer (and ignores dns.setDefaultResultOrder), so every call to
// http://localhost:3000 failed with `connect ECONNREFUSED ::1:3000`. The
// auth fixture's seedDemoUser then degraded to "continuing without seeded
// profile", which surfaced as dozens of unrelated-looking spec failures.
// Using the literal IPv4 address removes hostname resolution from the path
// entirely. The fixture derives its cookie URL from `baseURL`, so switching
// hosts stays in sync automatically.

// Round-27.1b: PORT-aware derivation. Default 3000 to match pre-Round-27
// behaviour. Set `PORT=3001 yarn test:e2e` to run a webServer on a
// different port (useful when port 3000 is occupied by another process
// in a sandbox where non-root `kill` cannot free it — see tests/SETUP.md).
// PLAYWRIGHT_BASE_URL overrides for deployed instances and stays a
// hard override — when set, the PORT-derived baseURL is ignored.
const PORT = process.env.PORT || '3000'

// Round-31.2 (HOTFIX from live-smoke failure): workers derivation
// MUST be hoisted OUTSIDE the `defineConfig({...})` object literal.
// An earlier version of this file declared `const w = ...; const
// workers = ...` as inline declarations INSIDE the object — which
// is a JavaScript SyntaxError (`Unexpected keyword 'const'`).
// The bug lurked from Round-30 because `yarn build` doesn't parse
// this file (Next's build pipeline doesn't execute the test
// runner config); only `yarn test:e2e` (via Playwright) ever
// evaluated it. The multi-worker smoke in Followup #1 surfaced
// the bug — and it's the canary any future "TypeError inside
// config" regression needs. The fix is structural: hoist the
// declarations to module scope, reference them via shorthand
// `workers: workers` (or implicit bare `workers,`) inside the
// object literal so the JS parser is happy. NaN-safe semantics
// preserved identically to Round-30 / Round-30.1.
const w = Number(process.env.PLAYWRIGHT_WORKERS)

// Round-99: DETERMINISTIC LOCAL RUNS. CI keeps its established 2-worker
// semantics (unchanged), but a local `yarn test:e2e` now defaults to a
// single worker. The tailored-CV specs are observable-state assertions
// (auto-closing overlay, stacked prep + preview dialogs): under 2 local
// workers the Next dev server compile path starves the renderer and the
// assertions race the animation frames. One worker removes that
// starvation without touching any assertion. An explicit
// `PLAYWRIGHT_WORKERS=N` still wins everywhere, and CI always gets 2 so
// its throughput/parallel-safety coverage is not reduced.
const isCi = Boolean(process.env.CI)
const workers = Number.isInteger(w) && w >= 1 ? w : isCi ? 2 : 1

// Round-101: reuseExistingServer is now environment-driven.
// When CI starts its own dev server (via webServer.command), the workflow
// sets PLAYWRIGHT_REUSE_EXISTING_SERVER=false so Playwright starts a fresh one.
// When running locally with `yarn dev` already running, set
// PLAYWRIGHT_REUSE_EXISTING_SERVER=true to reuse it. This makes server
// ownership explicit and portable across CI and local development.
// Round-101: reuseExistingServer is now environment-driven.
// When CI starts its own dev server (via webServer.command), the workflow
// sets PLAYWRIGHT_REUSE_EXISTING_SERVER=false so Playwright starts a fresh one.
// When running locally with `yarn dev` already running, set
// PLAYWRIGHT_REUSE_EXISTING_SERVER=true to reuse it. This makes server
// ownership explicit and portable across CI and local development.
// The value is parsed as a boolean: only the literal string "true" enables reuse.
// Default when unset is false (CI mode: Playwright starts its own dev server).
const reuseExistingServer = process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER === 'true'

/** Playwright config for /settings + dashboard navigation E2E.
 *
 * One project (chromium), one reporter (`list` so first-touch feedback is
 * immediate), one webServer (`yarn dev`). `reuseExistingServer: true` means:
 * if you already have `yarn dev` running locally, the test runner
 * will use that one — no double-boot. Set `PLAYWRIGHT_BASE_URL` to point
 * at a deployed instance if you want to run against staging.
 *
 * The tests rely on the demo-cookie auth path (no Clerk key required) —
 * see tests/e2e/_fixtures/auth.js for how each test seeds the cookie
 * before navigation, and lib/auth.js on the server side for how the
 * cookie is read.
 */
export default defineConfig({
  testDir: './tests/e2e',
  // Tests need a generous timeout: profile-save + toast + re-fetch is
  // ~1-2s in dev, but first navigation can cold-start a Next 15 compile.
  timeout: 60_000,
  expect: { timeout: 5_000 },
  // Round-31: fullyParallel = true is safe again, thanks to
  // per-test clerkId isolation in tests/e2e/_fixtures/auth.js.
  // Round-30 set fullyParallel = false as belt-and-braces after
  // discovering that per-worker-only isolation (per Round-30
  // migration) left tests within the SAME worker sharing the
  // same DEMO_CLERK_ID — a GDPR destructive op could cascade-
  // fail a parallel read-only test in the same worker. Round-31
  // replaces the module-load TEST_PARALLEL_INDEX derivation with
  // a PER-TEST testInfo.workerIndex + hash(testInfo.title) pair,
  // so every test has its own `demo-user-001-w${workerIdx}-h${hash}`
  // clerkId. Each test then owns its own Mongo document; the GDPR
  // destructive test wipes ONLY its own row and never touches a
  // parallel sibling. fullyParallel can flip back to true and the
  // spec suite regains the throughput Round-30 sacrificed. The
  // trade-off: at full parallelism with `workers: 2`, the runner
  // hits Mongo with N x seedDemoUser POSTs concurrently. seedApps
  // is a small upsert (12 docs) so this is fast; no observable
  // contention has surfaced.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Round-31.2 hotfix: workers value is bound at module scope ABOVE
  // this object literal (JS SyntaxError otherwise — declarations
  // cannot appear mid-literal). The shorthand `workers,` here reads
  // the module-scope const value into the config object's
  // `workers` property. NaN-safe semantics (Round-30 + Round-30.1)
  // preserved verbatim.
  workers,
  // Round-27.7 second-pass reviewer flagged that just rolling back
  // workers would cascade-fail dashboard-nav via shared
  // `demo-user-001` cookie. Round-29.3 SCAFFOLD: opt-in env override
  // — `PLAYWRIGHT_WORKERS=N yarn test:e2e` is honored, but the
  // cookie-collision risk DELIBERATELY remained unfixed so a local
  // maintainer flipping the var got cascade failures TODAY and
  // knew to land the per-worker-clerkId migration first (TODO
  // marker at tests/e2e/settings.spec.js — `Settings: GDPR art. 17
  // account delete`).
  //
  // Round-30 COMPLETES the migration: tests/e2e/_fixtures/auth.js
  // now derives the per-WORKER clerkId from `TEST_PARALLEL_INDEX`.
  // Round-31 further refines that to per-TEST (testInfo.workerIndex
  // + hash(testInfo.title)), so each test owns its own Mongo
  // document. Combined with `fullyParallel: true` flipped in
  // Round-31, the cascade is closed both cross-worker AND within-
  // worker. `workers: 2` (NOT 4) keeps `yarn dev`'s Next 15
  // compile path from starving on a 4-core laptop. Explicit
  // `PLAYWRIGHT_WORKERS` override still wins for power-users
  // tuning flaky CI weekends. NaN-safe: bad values (empty, 'foo',
  // '2.5') fall back to 2, NOT the playwright "auto = CPU count"
  // interpretation of `workers: 0`. The const declaration that
  // computes `w`/`workers` lives at module scope ABOVE this
  // object literal (Round-31.2 hotfix — JS SyntaxError otherwise).
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${PORT}`,
    // i18n pin: the specs assert the SWEDISH UI (sv is the product's
    // default locale). Without this, Playwright's default en-US
    // Accept-Language makes the server SSR English and every
    // Swedish-text assertion fails. sv-SE fixes the locale under test.
    locale: 'sv-SE',
    // Container/Docker default /dev/shm is 64 MB. Chromium's renderer
    // allocates its shared-memory buffers there and the page SIGSEGVs
    // ("page.goto: Page crashed") once a heavy route such as /dashboard
    // pushes past it — GitHub Actions ubuntu runners have the same 64 MB
    // default. `--disable-dev-shm-usage` moves those buffers to /tmp and
    // is the documented mitigation; without it the suite is flaky in any
    // container, regardless of the app code under test.
    launchOptions: { args: ['--disable-dev-shm-usage'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Video is a debugging aid, not an assertion. The ffmpeg capture path is
    // the heaviest consumer in the browser process and it SIGSEGVs the
    // renderer on /dashboard in memory-constrained containers (2 cores,
    // ~8 GB, 64 MB /dev/shm). Default stays retain-on-failure so CI keeps
    // its failure videos; set `PLAYWRIGHT_VIDEO=off` to run a suite without
    // capture on such boxes.
    video: process.env.PLAYWRIGHT_VIDEO === 'off' ? 'off' : 'retain-on-failure',
    // The demo-mode cookie is set per-test via context.addCookies() — no
    // global storageState needed.
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // Round-101: reuseExistingServer is now environment-driven.
    // When CI starts its own dev server (via webServer.command), the workflow
    // sets PLAYWRIGHT_REUSE_EXISTING_SERVER=false so Playwright starts a fresh one.
    // When running locally with `yarn dev` already running, set
    // PLAYWRIGHT_REUSE_EXISTING_SERVER=true to reuse it. This makes server
    // ownership explicit and portable across CI and local development.
    reuseExistingServer: reuseExistingServer,
    command: 'yarn dev',
    url: `http://127.0.0.1:${PORT}`,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    // Round-87: forward SKIP_LLM_E2E (when set by the operator) so
    // the webServer subprocess's lib/groq.js mock short-circuit fires
    // — `SKIP_LLM_E2E=true yarn test:e2e` keeps the suite quota-free
    // and deterministic. CI=true is inherited automatically via
    // process.env (Playwright merges this object into the child env),
    // which is how GitHub Actions runs get mock mode for free.
    env: {
      PORT,
      ...(process.env.SKIP_LLM_E2E ? { SKIP_LLM_E2E: process.env.SKIP_LLM_E2E } : {}),
    },
  },
})

// ROUND-99.1: DIAGNOSTIC LOGGING - log config, env var, parsed value, and resolved config at startup
console.log("=== Playwright Config Diagnostic ===");
console.log("Config filename: playwright.config.js");
console.log("PLAYWRIGHT_REUSE_EXISTING_SERVER:", JSON.stringify(process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER));
const parsedReuse = process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER === "true";
console.log("Parsed reuseExistingServer:", parsedReuse);
console.log("Resolved webServer.url: http://127.0.0.1:" + PORT);
console.log("webServer.reuseExistingServer:", reuseExistingServer);
console.log("Playwright version:", require("@playwright/test/package.json").version);
console.log("=== End Diagnostics ===");
