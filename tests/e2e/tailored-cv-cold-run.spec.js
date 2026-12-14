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

test.describe('Kör AI — cold cache-miss workflow', () => {
  test('cold run shows the aviation overlay before completion and persists the selected job', async ({ page }) => {
    let applyPosts = 0
    await page.route('**/api/apply-now', async (route) => {
      applyPosts += 1
      await new Promise((resolve) => setTimeout(resolve, 250))
      await route.fulfill({ json: MOCK_APPLICATION })
    })

    // Delay the genuine tailored-CV pipeline so the overlay is observable
    // before the stream completes.
    await page.route('**/api/tailored-cv', async (route) => {
      if (route.request().method() === 'POST') {
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
      await route.continue()
    })

    await page.addInitScript(() => {
      window.__cvStagesSeen = []
      const record = () => {
        for (const el of document.querySelectorAll('[data-testid^="cv-stage-"]')) {
          const id = el.getAttribute('data-testid')
          if (id && !window.__cvStagesSeen.includes(id)) window.__cvStagesSeen.push(id)
        }
      }
      document.addEventListener('DOMContentLoaded', () => {
        record()
        new MutationObserver(record).observe(document.documentElement, { childList: true, subtree: true })
      })
    })

    await page.goto('/dashboard')
    const button = page.getByRole('button', { name: /Kör AI-assistenten nu/i }).first()
    await button.click()

    // The aviation emblem overlay appears before the pipeline finishes.
    const overlay = page.getByTestId('cv-generation-overlay')
    await expect(overlay).toBeVisible({ timeout: 30_000 })

    // The prep application lands for the exact selected job.
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    const openTailored = page.getByTestId('tailored-cv-open-from-prep')
    await expect(openTailored).toBeVisible({ timeout: 30_000 })
    expect(applyPosts).toBe(1)

    await openTailored.click()
    const modal = page.getByTestId('tailored-cv-modal')
    await expect(modal).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('tailored-cv-preview')).toContainText(/Acme AB|Senior Frontend Developer/i)
    await expect(overlay).toHaveCount(0, { timeout: 30_000 })
  })

  test('warm cache reuses the stored Anpassat CV without a fake loader', async ({ page }) => {
    await page.route('**/api/apply-now', (route) =>
      route.fulfill({ json: MOCK_APPLICATION }),
    )
    await page.route('**/api/tailored-cv', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 100))
      await route.continue()
    })

    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).first().click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('tailored-cv-open-from-prep')).toBeVisible({ timeout: 30_000 })

    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /Kör AI-assistenten nu/i }).first().click()
    await expect(page.getByText('Använder sparat Anpassat CV')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('cv-generation-overlay')).toHaveCount(0)
  })
})
