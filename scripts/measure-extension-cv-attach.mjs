#!/usr/bin/env node
/**
 * Live measurement harness for the tailored-CV auto-attach flow (Round-100).
 *
 * Loads the unpacked `extension/` directory into a real (full, non-headless-
 * shell) Chromium via a Playwright persistent context, then exercises the
 * REAL two-page flow:
 *
 *   1. "Dashboard" page (http://localhost:<port>/dashboard-fixture) receives
 *      window.postMessage({ type: 'JOBBPILOTEN_ATTACH_CV', payload }) — the
 *      exact message `hooks/useTailoredCv.js#attachToExtension` posts.
 *      Because the dashboard host (localhost) differs from the job host
 *      (127.0.0.1), the content script only persists the payload to
 *      chrome.storage.local, exactly as in production.
 *   2. A fresh "job posting" page (http://127.0.0.1:<port>/jobb) loads; its
 *      content script consumes the pending entry and injects the PDF into
 *      the CV file input via DataTransfer.
 *
 * Assertions per iteration: input.files[0].name / .size / .type match the
 * generated PDF, and a POST /api/track { name: 'extension_cv_attach',
 * props: { ok: 1, reason: 'attached', jobId } } was captured.
 *
 * Also runs one fallback iteration against a page with NO file input:
 * expects the "Ladda ner CV:t och dra in det manuellt" toast with a download
 * link and a track event { ok: 0, reason: 'no_file_input' }.
 *
 * Usage:
 *   node scripts/measure-extension-cv-attach.mjs [--iterations=N]
 * Exit code 0 iff every iteration attached AND the fallback behaved.
 * Requires a display (headed Chromium): on a headless box it re-executes
 * itself under `xvfb-run` when available.
 */
import { chromium } from 'playwright-core'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXT_PATH = path.join(ROOT, 'extension')
const ITERATIONS = (() => {
  const arg = process.argv.find((a) => a.startsWith('--iterations='))
  const n = arg ? Number(arg.split('=')[1]) : 10
  return Number.isInteger(n) && n >= 1 ? n : 10
})()

// Headed Chromium needs an X display for extension loading. Re-exec under
// xvfb-run on headless boxes instead of failing obscurely.
if (!process.env.DISPLAY && !process.env.__JP_XVFB_WRAPPED) {
  const probe = spawnSync('which', ['xvfb-run'], { encoding: 'utf8' })
  if (probe.status === 0) {
    const r = spawnSync('xvfb-run', ['-a', process.execPath, fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: { ...process.env, __JP_XVFB_WRAPPED: '1' },
    })
    process.exit(r.status ?? 1)
  }
}

function findFullChromium() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright')
  const dirs = fs.existsSync(base)
    ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
    : []
  for (const d of dirs) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const p = path.join(base, d, rel)
      if (fs.existsSync(p)) return p
    }
  }
  return null
}

const JOB_HTML = `<!doctype html><html lang="sv"><head><title>Frontend-utvecklare — Testbolaget</title></head>
<body><h1>Frontend-utvecklare</h1>
<form><label for="cv-file">Ladda upp CV</label>
<input type="file" id="cv-file" name="cv" accept=".pdf">
<label for="brev-file">Personligt brev</label>
<input type="file" id="brev-file" name="cover" accept=".pdf"></form>
</body></html>`
const NOINPUT_HTML = `<!doctype html><html lang="sv"><head><title>Annons utan formulär</title></head>
<body><h1>Frontend-utvecklare</h1><p>Ansök via e-post.</p></body></html>`
const DASH_HTML = `<!doctype html><html lang="sv"><head><title>Dashboard-fixture</title></head>
<body><h1>Dashboard</h1></body></html>`

const trackEvents = []
const server = http.createServer((req, res) => {
  if (req.url === '/api/track' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      try { trackEvents.push(JSON.parse(body)) } catch { /* ignore */ }
      res.writeHead(204); res.end()
    })
    return
  }
  const html = req.url.startsWith('/noinput') ? NOINPUT_HTML
    : req.url.startsWith('/dashboard') ? DASH_HTML
    : JOB_HTML
  res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html)
})
await new Promise((r) => server.listen(0, '0.0.0.0', r))
const port = server.address().port
const JOB_BASE = `http://127.0.0.1:${port}`
const DASH_BASE = `http://localhost:${port}`
const jobUrl = `${JOB_BASE}/jobb`

const exe = findFullChromium()
if (!exe) {
  console.error('No full Chromium build found under ~/.cache/ms-playwright (headless shells cannot load extensions). Run: npx playwright install chromium')
  server.close(); process.exit(2)
}
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ext-attach-'))
let ctx
const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function until(fn, timeoutMs, stepMs = 250) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() <= deadline) {
    last = await fn()
    if (last) return last
    await sleep(stepMs)
  }
  return last
}

try {
  ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: exe,
    headless: false,
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  })
  let sw = ctx.serviceWorkers()[0]
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 })
  console.log(`extension service worker: ${sw.url()}`)
  console.log(`chromium: ${exe}`)
  console.log(`fixture: dashboard=${DASH_BASE} job=${jobUrl}`)
  console.log(`iterations: ${ITERATIONS}`)

  for (let i = 1; i <= ITERATIONS; i++) {
    const jobId = `harness-job-${i}`
    const fileName = `testbolaget-cv-${i}.pdf`
    const pdf = Buffer.from(
      `%PDF-1.4\n% harness iteration ${i}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
    )
    const payload = {
      jobId,
      fileName,
      mimeType: 'application/pdf',
      jobUrl,
      baseUrl: JOB_BASE,
      downloadUrl: `${JOB_BASE}/api/tailored-cv/pdf?jobId=${jobId}`,
      base64: pdf.toString('base64'),
    }

    // 1) Dashboard page posts the hand-off (storage only — different host).
    const dash = await ctx.newPage()
    await dash.goto(`${DASH_BASE}/dashboard-fixture`, { waitUntil: 'load' })
    await dash.evaluate((p) => {
      window.postMessage({ type: 'JOBBPILOTEN_ATTACH_CV', payload: p }, '*')
    }, payload)
    await sleep(600)
    await dash.close()

    // 2) Job page consumes the pending entry on load.
    const page = await ctx.newPage()
    await page.goto(jobUrl, { waitUntil: 'load' })
    const marker = await page.evaluate(() =>
      document.documentElement.getAttribute('data-jobbpiloten-ext'))
    const fileState = await until(async () => {
      const f = await page.evaluate(() => {
        const input = document.querySelector('input[type="file"][name="cv"], #cv-file')
        if (!input || !input.files || input.files.length === 0) return null
        return { name: input.files[0].name, size: input.files[0].size, type: input.files[0].type }
      })
      return f && f.name === fileName ? f : null
    }, 15000)
    const track = await until(async () =>
      trackEvents.find((e) => e.name === 'extension_cv_attach' && e.props?.jobId === jobId) || null, 5000)
    const toast = await page.evaluate(() =>
      document.getElementById('__jobbpiloten_toast')?.textContent || null)
    await page.close()

    const ok = Boolean(fileState)
      && fileState.name === fileName
      && fileState.size === pdf.length
      && fileState.type === 'application/pdf'
      && track?.props?.ok === 1
      && track?.props?.reason === 'attached'
    results.push({ i, jobId, ok, marker, fileState, expectedSize: pdf.length, track: track?.props || null, toast })
    console.log(`iter ${i}: ${ok ? 'PASS' : 'FAIL'} marker=${marker} file=${JSON.stringify(fileState)} expectedSize=${pdf.length} track=${JSON.stringify(track?.props || null)}`)
  }

  // Fallback iteration: posting without any file input.
  const fbJobId = 'harness-job-fallback'
  const fbPdf = Buffer.from('%PDF-1.4\n% fallback\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
  const dash = await ctx.newPage()
  await dash.goto(`${DASH_BASE}/dashboard-fixture`, { waitUntil: 'load' })
  await dash.evaluate((p) => {
    window.postMessage({ type: 'JOBBPILOTEN_ATTACH_CV', payload: p }, '*')
  }, {
    jobId: fbJobId,
    fileName: 'testbolaget-cv.pdf',
    mimeType: 'application/pdf',
    jobUrl: `${JOB_BASE}/noinput`,
    baseUrl: JOB_BASE,
    downloadUrl: `${JOB_BASE}/api/tailored-cv/pdf?jobId=${fbJobId}`,
    base64: fbPdf.toString('base64'),
  })
  await sleep(600)
  await dash.close()
  const fbPage = await ctx.newPage()
  await fbPage.goto(`${JOB_BASE}/noinput`, { waitUntil: 'load' })
  const fb = await until(async () => {
    const state = await fbPage.evaluate(() => {
      const toast = document.getElementById('__jobbpiloten_toast')
      const link = toast?.querySelector('a')
      return toast ? { text: toast.textContent, href: link?.getAttribute('href') || null } : null
    })
    return state && /dra in det manuellt/.test(state.text || '') ? state : null
  }, 20000)
  const fbTrack = await until(async () =>
    trackEvents.find((e) => e.props?.jobId === fbJobId) || null, 5000)
  await fbPage.close()
  const fbOk = Boolean(fb) && fb.href?.includes(`/api/tailored-cv/pdf?jobId=${fbJobId}`)
    && fbTrack?.props?.ok === 0 && fbTrack?.props?.reason === 'no_file_input'
  console.log(`fallback: ${fbOk ? 'PASS' : 'FAIL'} toast=${JSON.stringify(fb)} track=${JSON.stringify(fbTrack?.props || null)}`)

  const passed = results.filter((r) => r.ok).length
  console.log(`\nATTACH RESULT: ${passed}/${ITERATIONS} attached (${ITERATIONS ? Math.round((passed / ITERATIONS) * 100) : 0}%), fallback ${fbOk ? 'PASS' : 'FAIL'}`)
  if (passed !== ITERATIONS || !fbOk) process.exitCode = 1
} catch (e) {
  console.error('HARNESS FAILED:', e.message)
  process.exitCode = 2
} finally {
  try { await ctx?.close() } catch { /* ignore */ }
  server.close()
  fs.rmSync(userDataDir, { recursive: true, force: true })
}
