import { test, expect } from './_fixtures/auth'

const FIRST_JOB = {
  id: 'job-first',
  title: 'Första jobbet',
  company: 'Första AB',
  location: 'Stockholm',
  source: 'Ledigajobb',
  url: 'https://ledigajobb.se/jobs/first',
  jobUrl: 'https://ledigajobb.se/jobs/first',
}

const SECOND_JOB = {
  id: 'job-second',
  title: 'Andra jobbet',
  company: 'Andra AB',
  location: 'Göteborg',
  source: 'Ledigajobb',
  url: 'https://ledigajobb.se/jobs/second',
  jobUrl: 'https://ledigajobb.se/jobs/second',
}

test.describe('Förbered from a non-first card', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [FIRST_JOB, SECOND_JOB], hasMore: false } }),
    )
    await page.route('**/api/apply-now', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}')
      const job = body.jobId === SECOND_JOB.id ? SECOND_JOB : FIRST_JOB
      await route.fulfill({
        json: {
          ok: true,
          application: {
            id: 'app-' + job.id,
            jobId: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            source: job.source,
            jobUrl: job.jobUrl,
            externalId: null,
            coverLetter: 'Hej ' + job.company,
            status: 'prepared',
          },
        },
      })
    })
    await page.route('**/api/tailored-cv', (route) => route.continue())
  })

  test('preparing the second card uses that job for preparation, CV and destination', async ({ page, context }) => {
    await context.route('https://ledigajobb.se/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>annons</body></html>' }),
    )

    await page.goto('/dashboard')
    await page.waitForSelector('button:has-text("Förbered")', { state: 'visible', timeout: 30_000 })

    const prepareButtons = page.getByRole('button', { name: /^Förbered$/ })
    await prepareButtons.nth(1).click()

    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(SECOND_JOB.company)
    await expect(dialog).toContainText(SECOND_JOB.title)

    const openTailored = page.getByTestId('tailored-cv-open-from-prep')
    await expect(openTailored).toBeVisible({ timeout: 30_000 })
    await openTailored.click()
    await expect(page.getByTestId('tailored-cv-modal')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('tailored-cv-modal')).toContainText(SECOND_JOB.company)

    const link = page.getByTestId('open-application-page')
    await expect(link).toHaveAttribute('href', SECOND_JOB.jobUrl)
  })
})
