// tests/e2e/tailored-cv.spec.js
//
// E2E coverage for "Skräddarsytt CV per ansökan":
//
//   1. Assistant run → real NDJSON pipeline stages → preview modal with
//      the tailored CV, the change list and the download link. The
//      honesty gate is asserted END-TO-END: the LLM mock deliberately
//      returns "Kubernetes" (a skill the CV lacks) and "Tesla" (an
//      employer the CV never had); neither may reach the preview.
//   2. The full-screen generation overlay renders the real pipeline
//      stages (driven by a deliberately delayed API response so the
//      overlay is observable).
//   3. No uploaded CV → friendly inline upload prompt, never an error.
//   4. Requirements notice: "Ansök ändå" proceeds into the normal prep
//      flow; "Stäng" dismisses it permanently for that jobId.
//
// LLM calls run in mock mode (SKIP_LLM_E2E=true, or CI=true) exactly
// like the rest of the suite — see lib/groq.js#isLlmMockMode.

import { test, expect } from './_fixtures/auth'

const MOCK_APPLICATION = {
  ok: true,
  application: {
    id: 'app-e2e-tailored',
    jobId: 'af-e2e-tailored',
    externalId: null,
    title: 'Senior Frontend Developer',
    company: 'Acme AB',
    location: 'Stockholm',
    source: 'Arbetsförmedlingen',
    jobUrl: 'https://example.com/jobs/af-e2e-tailored',
    coverLetter:
      'Hej Acme AB, jag har byggt gränssnitt i React och TypeScript på Spotify och Klarna. ' +
      'Med vänliga hälsningar, Demo Användare',
    status: 'prepared',
  },
}

const REQUIRING_JOB = {
  id: 'af-e2e-lager',
  title: 'Lagerarbetare',
  company: 'Lagerbolaget AB',
  location: 'Stockholm',
  source: 'Arbetsförmedlingen',
  url: 'https://example.com/jobs/af-e2e-lager',
  description: [
    'Vi söker en lagerarbetare till vårt team i Stockholm.',
    '',
    'Krav:',
    '- Truckkörkort',
    '- Erfarenhet av lagerarbete',
  ].join('\n'),
}

test.describe('Skräddarsytt CV — generation and preview', () => {
  test('assistant run tailors a CV; the honesty gate keeps unverified claims out', async ({ page }) => {
    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )
    // Count REAL generation requests. "Regenerera" is a cache-bust, so
    // the assertion is that a SECOND POST actually reaches the route —
    // stronger (and race-free) than re-checking that the modal, which
    // never closes during regeneration, is still visible.
    let generationPosts = 0
    await page.route('**/api/tailored-cv', async (route) => {
      if (route.request().method() === 'POST') generationPosts += 1
      await route.continue()
    })

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).click()

    // The prep modal lands first (the assistant's application), and the
    // tailored CV for that job is generated alongside it.
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })

    const openTailored = page.getByTestId('tailored-cv-open-from-prep')
    await expect(openTailored).toBeVisible({ timeout: 30_000 })
    await openTailored.click()

    const modal = page.getByTestId('tailored-cv-modal')
    await expect(modal).toBeVisible({ timeout: 10_000 })

    const preview = page.getByTestId('tailored-cv-preview')
    await expect(preview).toBeVisible()
    const text = await preview.innerText()

    // Traceable content from the seeded demo CV survives…
    expect(text).toMatch(/Klarna|Spotify/)
    // …while the model's unverified claims are dropped by the gate.
    expect(text).not.toMatch(/kubernetes/i)
    expect(text).not.toMatch(/tesla/i)

    // Machine-readable change summary is rendered.
    await expect(page.getByTestId('tailored-cv-changes')).toBeVisible()

    // Download points at the stored PDF for this jobId.
    await expect(page.getByTestId('tailored-cv-download')).toHaveAttribute(
      'href',
      /\/api\/tailored-cv\/pdf\?jobId=af-e2e-tailored/,
    )

    // "Regenerera" is an explicit cache-bust that keeps the preview open.
    const regenerate = page.getByTestId('tailored-cv-regenerate')
    await expect(regenerate).toBeEnabled({ timeout: 10_000 })
    const postsBefore = generationPosts
    await regenerate.click({ timeout: 30_000 })
    // The second generation request is the observable proof of the
    // cache-bust — the modal itself stays mounted throughout.
    await expect
      .poll(() => generationPosts, {
        timeout: 30_000,
        message: 'Regenerera must issue a new POST /api/tailored-cv',
      })
      .toBeGreaterThan(postsBefore)
    await expect(modal).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('tailored-cv-preview')).toHaveText(/Klarna|Spotify/, {
      timeout: 30_000,
    })
  })

  test('apply posts the tailored PDF to the extension for auto-attach', async ({ page, context }) => {
    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )
    // Capture the hand-off the dashboard makes to the extension content
    // script. The content script's own injection/fallback behaviour is
    // unit-tested (tests/unit/tailored-cv-attach.test.mjs); this asserts
    // the PRODUCT side of the contract: pressing the apply link on a job
    // that has a tailored CV posts the real PDF bytes.
    await page.addInitScript(() => {
      window.__attachPayloads = []
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'JOBBPILOTEN_ATTACH_CV') {
          window.__attachPayloads.push(event.data.payload)
        }
      })
    })
    // The apply link is an external target=_blank; keep the popup local so
    // the test never reaches the network.
    await context.route('https://example.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>annons</body></html>' }),
    )

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    // The prep flow must have produced the tailored CV first, otherwise
    // there is nothing to attach and the assertion below would be vacuous.
    await expect(page.getByTestId('tailored-cv-open-from-prep')).toBeVisible({ timeout: 30_000 })

    const applyLink = page.getByTestId('open-application-page')
    await expect(applyLink).toBeVisible()
    await Promise.all([
      context.waitForEvent('page').catch(() => null),
      applyLink.click(),
    ])

    await expect
      .poll(() => page.evaluate(() => window.__attachPayloads?.length || 0), {
        timeout: 15_000,
        message: 'apply must post JOBBPILOTEN_ATTACH_CV to the extension',
      })
      .toBeGreaterThan(0)

    const payload = await page.evaluate(() => window.__attachPayloads[0])
    expect(payload.jobId).toBe('af-e2e-tailored')
    expect(payload.mimeType).toBe('application/pdf')
    expect(payload.fileName).toMatch(/\.pdf$/)
    expect(payload.downloadUrl).toContain('/api/tailored-cv/pdf?jobId=af-e2e-tailored')
    // Real PDF bytes, not a placeholder: the base64 of `%PDF-`.
    expect(payload.base64.slice(0, 5)).toBe('JVBER')
  })

  test('generation overlay renders the real pipeline stages', async ({ page }) => {
    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )
    // Record every stage testid that ever enters the DOM. The overlay
    // auto-closes 900 ms after `done`, so sampling one testid at a time
    // can miss a row that was attached and then unmounted between
    // frames. A MutationObserver records the same real DOM attachments
    // without weakening the assertion: all five stages must have been
    // rendered by the live stream.
    await page.addInitScript(() => {
      window.__cvStagesSeen = []
      window.__cvOverlayRole = null
      const record = () => {
        for (const el of document.querySelectorAll('[data-testid^="cv-stage-"]')) {
          const id = el.getAttribute('data-testid')
          if (id && !window.__cvStagesSeen.includes(id)) window.__cvStagesSeen.push(id)
        }
        // Capture the overlay's role from the LIVE node the moment it
        // exists. Reading it later via a locator races the 900 ms
        // auto-close (the overlay can unmount between assertions).
        const overlayEl = document.querySelector('[data-testid="cv-generation-overlay"]')
        if (overlayEl) window.__cvOverlayRole = overlayEl.getAttribute('role')
      }
      document.addEventListener('DOMContentLoaded', () => {
        record()
        new MutationObserver(record).observe(document.documentElement, {
          childList: true,
          subtree: true,
        })
      })
    })

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).click()

    const overlay = page.getByTestId('cv-generation-overlay')
    await expect(overlay).toBeVisible({ timeout: 30_000 })
    // The backdrop must not block the dashboard: the overlay is a status
    // region, not a modal dialog. Assert the role RECORDED while the
    // overlay was mounted — a locator read here would race the 900 ms
    // auto-close that follows `done`.
    await expect
      .poll(() => page.evaluate(() => window.__cvOverlayRole), {
        timeout: 30_000,
        message: 'the generation overlay must render role="status"',
      })
      .toBe('status')
    // The checklist is the real stage list: reading → matching →
    // tailoring → rendering → ready. Poll for the recorded set: the
    // observer keeps what entered the DOM even after the overlay closes.
    await expect
      .poll(
        () => page.evaluate(() => [...(window.__cvStagesSeen || [])].sort()),
        { timeout: 30_000, message: 'the overlay must render all five pipeline stages' },
      )
      .toEqual([
        'cv-stage-matching',
        'cv-stage-reading',
        'cv-stage-ready',
        'cv-stage-rendering',
        'cv-stage-tailoring',
      ])
  })

  test('no uploaded CV → friendly upload prompt instead of an error', async ({ page }) => {
    // Wipe the seeded CV so the generation pipeline reports `no_cv`.
    const clear = await page.request.post('/api/profile', {
      headers: { 'Content-Type': 'application/json' },
      data: { cvText: '', cvSummary: '' },
    })
    expect(clear.ok()).toBe(true)

    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).click()

    const prompt = page.getByTestId('tailored-cv-no-cv-prompt')
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await expect(prompt).toContainText(/Ladda upp ditt CV/i)
    await expect(page.getByTestId('tailored-cv-no-cv-cta')).toHaveAttribute('href', '/settings?group=profil&section=career')
  })
})

test.describe('Requirements not met — non-blocking notice', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [REQUIRING_JOB], hasMore: false } }),
    )
    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )
  })

  test('"Ansök ändå" proceeds into the normal prepare flow', async ({ page }) => {
    await page.goto('/dashboard')
    const prepare = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepare.click()

    const notice = page.getByTestId('requirement-notice')
    await expect(notice).toBeVisible({ timeout: 20_000 })
    // The notice lists the hard requirements only.
    await expect(notice).toContainText(/Truckkörkort/i)

    await page.getByTestId('requirement-apply-anyway').click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
  })

  test('"Stäng" dismisses the notice permanently for that job', async ({ page }) => {
    await page.goto('/dashboard')
    const prepare = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepare.click()

    await expect(page.getByTestId('requirement-notice')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('requirement-dismiss').click()
    await expect(page.getByTestId('requirement-notice')).toHaveCount(0)

    // Same job again: no notice, the normal flow runs straight away.
    await prepare.click()
    await expect(page.getByTestId('requirement-notice')).toHaveCount(0)
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })

    // …and it stays dismissed across a reload (persisted per jobId).
    await page.reload()
    await page.getByRole('button', { name: /^Förbered$/ }).first().click()
    await expect(page.getByTestId('requirement-notice')).toHaveCount(0)
  })
})
