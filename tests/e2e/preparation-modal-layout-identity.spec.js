import { test, expect } from './_fixtures/auth'

const JOB = {
  id: 'job-modal-identity',
  title: 'En mycket lång jobbtitel som måste förbli läsbar utan horisontell scroll i modalen',
  company: 'Ett företag med ett väldigt långt namn AB',
  location: 'Stockholm',
  source: 'Ledigajobb',
  url: 'https://ledigajobb.se/jobs/modal-identity',
  jobUrl: 'https://ledigajobb.se/jobs/modal-identity',
}

test.describe('Preparation modal layout and identity', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [JOB], hasMore: false } }),
    )
    await page.route('**/api/apply-now', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}')
      await route.fulfill({
        json: {
          ok: true,
          application: {
            id: 'app-' + (body.jobId || JOB.id),
            jobId: body.jobId || JOB.id,
            title: body.title || JOB.title,
            company: body.company || JOB.company,
            location: body.location || JOB.location,
            source: body.source || JOB.source,
            jobUrl: body.jobUrl || JOB.jobUrl,
            externalId: null,
            coverLetter: 'Hej ' + (body.company || JOB.company),
            status: 'prepared',
          },
        },
      })
    })
    await page.route('**/api/tailored-cv', (route) => route.continue())
  })

  for (const width of [1280, 390]) {
    test(`modal has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/dashboard')
      await page.waitForSelector('button:has-text("Förbered")', { state: 'visible', timeout: 30_000 })
      await page.getByRole('button', { name: /^Förbered$/ }).first().click()
      await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })

      const noOverflow = await page.evaluate(() =>
        document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      )
      expect(noOverflow).toBe(true)

      const dialog = page.getByRole('dialog')
      const box = await dialog.boundingBox()
      expect(box).not.toBeNull()
      expect(box.width).toBeLessThanOrEqual(width + 1)

      // Identity: all visible job-derived fields belong to the same job.
      await expect(dialog).toContainText(JOB.company)
      await expect(dialog).toContainText(JOB.title)
      const link = page.getByTestId('open-application-page')
      await expect(link).toHaveAttribute('href', JOB.jobUrl)
      const openTailored = page.getByTestId('tailored-cv-open-from-prep')
      await expect(openTailored).toBeVisible({ timeout: 30_000 })
    })
  }
})
