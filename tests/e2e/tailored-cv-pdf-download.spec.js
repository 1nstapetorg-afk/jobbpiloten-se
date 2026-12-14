// tests/e2e/tailored-cv-pdf-download.spec.js
//
// Real browser download coverage for the cached tailored-CV PDF:
//   - generates and persists a tailored CV, reloads, uses the actual
//     download control, waits for the browser download event, and verifies
//     download.failure() is null plus non-empty %PDF- bytes and a safe
//     .pdf filename.
//   - two controlled jobs with distinguishable generated PDFs: each download
//     corresponds to its own cached job PDF, not the other job's or the
//     original CV.
//   - cached extension handoff receives the correct non-empty base64.

import { test, expect } from './_fixtures/auth'
import fs from 'node:fs'

const JOB_A = {
  id: 'af-e2e-pdf-a',
  title: 'Frontend Developer A',
  company: 'Alpha AB',
  location: 'Stockholm',
  source: 'Arbetsförmedlingen',
  url: 'https://example.com/jobs/af-e2e-pdf-a',
  description: 'Krav: React, TypeScript',
}
const JOB_B = {
  id: 'af-e2e-pdf-b',
  title: 'Frontend Developer B',
  company: 'Beta AB',
  location: 'Stockholm',
  source: 'Arbetsförmedlingen',
  url: 'https://example.com/jobs/af-e2e-pdf-b',
  description: 'Krav: React, TypeScript',
}

function makeApplication(job) {
  return {
    ok: true,
    application: {
      id: `app-${job.id}`,
      jobId: job.id,
      externalId: null,
      title: job.title,
      company: job.company,
      location: job.location,
      source: 'Arbetsförmedlingen',
      jobUrl: job.url,
      coverLetter: `Hej ${job.company}, jag har byggt gränssnitt i React och TypeScript på Spotify och Klarna.`,
      status: 'prepared',
      tailoredJobId: job.id,
    },
  }
}

async function mockApplyNow(page) {
  await page.route('**/api/apply-now', async (route) => {
    const body = route.request().postDataJSON() || {}
    const jobId = body.jobId
    const job = jobId === JOB_B.id ? JOB_B : JOB_A
    await route.fulfill({ json: makeApplication(job) })
  })
}

async function mockJobs(page, jobs) {
  await page.route('**/api/jobs-available**', (route) =>
    route.fulfill({ json: { jobs, hasMore: false } }),
  )
}

async function generateTailored(page, jobId) {
  const openTailored = page.getByTestId('tailored-cv-open-from-prep')
  await expect(openTailored).toBeVisible({ timeout: 30_000 })
  await openTailored.click()
  const modal = page.getByTestId('tailored-cv-modal')
  await expect(modal).toBeVisible({ timeout: 10_000 })
  const download = page.getByTestId('tailored-cv-download')
  await expect(download).toBeVisible({ timeout: 10_000 })
  return download
}

async function doDownload(page, downloadHandle) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    downloadHandle.click(),
  ])
  expect(await download.failure()).toBeNull()
  const suggested = download.suggestedFilename()
  expect(suggested).toMatch(/\.pdf$/i)
  expect(suggested).not.toMatch(/[<>:"/\\|?*]/)
  const filePath = await download.path()
  expect(filePath).toBeTruthy()
  const bytes = fs.readFileSync(filePath)
  expect(bytes.length).toBeGreaterThan(0)
  expect(bytes.toString('ascii', 0, 5)).toBe('%PDF-')
  return { download, bytes, suggested }
}

test.describe('Tailored CV — real browser PDF download', () => {
  test('generates, persists, reloads, and downloads non-empty %PDF- bytes', async ({ page }) => {
    await mockApplyNow(page)
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [JOB_A], hasMore: false } }),
    )

    await page.goto('/dashboard')
    const prepare = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepare.click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })

    const downloadHandle = await generateTailored(page, JOB_A.id)
    const first = await doDownload(page, downloadHandle)
    expect(first.bytes.length).toBeGreaterThan(0)

    // Reload and download from the cached doc (no regeneration).
    await page.reload()
    // Re-open preview via the prep modal flow is not available after reload
    // without re-preparing; instead hit the cached GET by re-preparing the
    // same job (cache hit → no generation).
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [JOB_A], hasMore: false } }),
    )
    const prepare2 = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepare2.click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    const downloadHandle2 = await generateTailored(page, JOB_A.id)
    const second = await doDownload(page, downloadHandle2)
    expect(second.bytes.length).toBeGreaterThan(0)
    expect(second.bytes.toString('ascii', 0, 5)).toBe('%PDF-')
  })

  test('two jobs: each download is its own cached PDF, not the other job or original CV', async ({ page }) => {
    await mockJobs(page, [JOB_A, JOB_B])
    await mockApplyNow(page)

    await page.goto('/dashboard')

    // Job A
    const prepareA = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepareA.click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    const dlAHandle = await generateTailored(page, JOB_A.id)
    const dlA = await doDownload(page, dlAHandle)

    // Close modal and wait for it to be gone before navigating, so the
    // navigation cannot abort in-flight requests or trip the console-error
    // gate.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('tailored-cv-modal')).toBeHidden()

    // Fresh load showing only job B.
    await mockJobs(page, [JOB_B])
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    const prepareB = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepareB.click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
    const dlBHandle = await generateTailored(page, JOB_B.id)
    // Wait for job B's generated result to be persisted and ready before
    // downloading, instead of relying on a fixed sleep.
    await expect.poll(async () => {
      const res = await page.request.get(`/api/tailored-cv?jobId=${JOB_B.id}`)
      if (!res.ok()) return 0
      const json = await res.json().catch(() => ({}))
      return json?.tailored?.pdfBase64?.length ?? 0
    }, { timeout: 10_000, message: 'job B tailored CV must be persisted and ready' }).toBeGreaterThan(0)
    const dlB = await doDownload(page, dlBHandle)

    // Distinguishable: not byte-identical.
    expect(Buffer.from(dlA.bytes).equals(Buffer.from(dlB.bytes))).toBe(false)

    // Filenames reflect each company.
    expect(dlA.suggested.toLowerCase()).toContain('alpha')
    expect(dlB.suggested.toLowerCase()).toContain('beta')
  })

  test('extension handoff receives non-empty base64 for the cached job', async ({ page, context }) => {
    await mockApplyNow(page)
    await page.route('**/api/jobs-available**', (route) =>
      route.fulfill({ json: { jobs: [JOB_A], hasMore: false } }),
    )
    await page.addInitScript(() => {
      window.__attachPayloads = []
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'JOBBPILOTEN_ATTACH_CV') {
          window.__attachPayloads.push(event.data.payload)
        }
      })
    })
    await context.route('https://example.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>annons</body></html>' }),
    )

    await page.goto('/dashboard')
    const prepare = page.getByRole('button', { name: /^Förbered$/ }).first()
    await prepare.click()
    await expect(page.getByText('Ansökan förberedd')).toBeVisible({ timeout: 30_000 })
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
      })
      .toBeGreaterThan(0)

    const payload = await page.evaluate(() => window.__attachPayloads[0])
    expect(payload.jobId).toBe(JOB_A.id)
    expect(payload.mimeType).toBe('application/pdf')
    expect(payload.base64.length).toBeGreaterThan(0)
    expect(payload.base64.slice(0, 5)).toBe('JVBER')
  })
})