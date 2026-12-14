// tests/e2e/dashboard-af-compliance.spec.js
//
// Round-41 / Part 7 (Sub-feature 3 — AF compliance check) — live e2e
// smoke for the AF compliance (Aktivitetsrapport) card on the dashboard.
//
// What we lock
// ------------
//   1. The Aktivitetsrapport card wrapper renders
//      (data-testid="aktivitetsrapport-card")
//   2. The AF compliance sub-card renders
//      (data-testid="af-compliance")
//   3. The status chip renders with one of the 3 status labels
//      (data-testid="af-compliance-chip")
//   4. The progress bar renders
//      (data-testid="af-compliance-bar")
//   5. The regulatory disclaimer renders
//      (data-testid="af-compliance-disclaimer")
//   6. The "Ladda ner PDF" download button renders
//      (data-testid="af-compliance-download")
//
// What we don't lock
// ------------------
//   - The pace-marker overlay (data-testid="af-compliance-pace-marker")
//     is conditionally rendered (guarded by `paceRequired > 0 &&
//     paceRequired < pace.target`). On day 1 of the month, the marker is
//     hidden — a non-failure. The structural-lock test in
//     tests/unit/af-compliance-jsx.test.mjs pins the guard pattern, so
//     the e2e doesn't need to re-assert it.
//   - The exact chip text. The status branch depends on the seed data
//     (status='prepared' apps from the onboarding auto-seed do NOT count
//     toward the pace, so a fresh demo user with 0 'applied' apps will
//     see "Du ligger efter takten"). We assert the chip is one of the 3
//     valid status labels via a regex match, not a literal.
//   - The progress bar fill width. The % depends on the
//     applied/target ratio which is fixture-driven.
//
// Mode branching
// --------------
// The card is a dashboard feature that renders in both auth modes. In Clerk
// mode the per-test demo cookie is not honoured by the server, so the seeded
// profile row is unreachable from the browser:
//   • Clerk mode → skip the whole suite (covered by tests/unit/af-compliance-jsx.test.mjs
//     + the dashboard/e2e smoke for clerk-configured users).
//   • Demo mode → assert against the auth-fixture seed (see below).
//
// Seeding: the auth fixture's `seedDemoUser(context)` already runs before
// every test body and POSTs the canonical demo profile + 12 sample apps for
// the per-test clerkId, then verifies the record. This spec must NOT seed
// again — an earlier revision posted to `/api/cv-text`, which does not exist
// (the CV rides on the single `/api/profile` POST), and the resulting 404
// made the test skip itself in exactly the mode it was written for.
//
// Timing: the first `/dashboard` request against a cold `yarn dev` server
// pays the route-compile + hydration cost, which routinely exceeds the 5 s
// default expect timeout. The card itself is UNCONDITIONAL in the dashboard
// JSX (no data gate), so waiting longer cannot mask a "card should be
// hidden" regression — it only tolerates cold-start latency.
//
// The Playwright runner process does NOT load Next.js's `.env` (only the
// dev server does), so any spec that branches on a server-side mode decision
// must first re-hydrate the same env vars. See _helpers/serverEnv.js.

import { test, expect } from './_fixtures/auth'
import { loadServerEnv } from './_helpers/serverEnv'
import { isClerkConfiguredServer } from '../../lib/clerk-config.js'

loadServerEnv()

const CLERK_MODE = isClerkConfiguredServer()

// Valid status labels the chip may render (exactly one for any given
// applied/paceRequired pair). Asserted via regex so the test is robust to
// fixture-data variation.
const STATUS_REGEX = /^(Du ligger efter takten|Standardmål uppnått|Standardmål ej uppnått)$/

test.describe('Round-41 / Part 7 — AF compliance card render', () => {
  if (CLERK_MODE) {
    test.skip('AF compliance card is a dashboard feature; skipped in Clerk-mode server')
  }

  test('Aktivitetsrapport card + AF compliance sub-card render with all surfaces', async ({ page }) => {
    // No local seeding here on purpose: the auth fixture's
    // `seedDemoUser(context)` already POSTs the canonical demo profile
    // (18 fields incl. cvText) and the 12 sample applications into the
    // per-test clerkId row BEFORE the test body runs, then verifies the
    // app count. Re-seeding from the spec only duplicated that work and
    // drifted from the real endpoint set.

    // 1. The Aktivitetsrapport card wrapper is rendered.
    await page.goto('/dashboard', { waitUntil: 'load' })
    const card = page.getByTestId('aktivitetsrapport-card')
    await expect(card, 'Aktivitetsrapport card wrapper is rendered').toBeVisible({ timeout: 30_000 })

    // 2. The AF compliance sub-card is visible.
    const afCard = page.getByTestId('af-compliance')
    await expect(afCard, 'AF compliance sub-card is rendered inside the Aktivitetsrapport card').toBeVisible()

    // 3. The status chip is visible with one of the 3 valid status labels.
    const chip = page.getByTestId('af-compliance-chip')
    await expect(chip, 'AF compliance status chip is rendered').toBeVisible()
    await expect(chip).toContainText(STATUS_REGEX)

    // 4. The progress bar renders.
    const bar = page.getByTestId('af-compliance-bar')
    await expect(bar, 'AF compliance progress bar is rendered').toBeVisible()

    // 5. The regulatory disclaimer renders.
    const disclaimer = page.getByTestId('af-compliance-disclaimer')
    await expect(disclaimer, 'AF compliance regulatory disclaimer is rendered').toBeVisible()

    // 6. The "Ladda ner PDF" download button renders.
    const download = page.getByTestId('af-compliance-download')
    await expect(download, 'AF compliance PDF download button is rendered').toBeVisible()
  })
})
