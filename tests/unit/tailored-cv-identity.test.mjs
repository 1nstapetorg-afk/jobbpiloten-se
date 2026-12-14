// tests/unit/tailored-cv-identity.test.mjs
//
// Canonical job identity regression coverage. The chains below must stay
// stable so dashboard generation, apply-now, Förbered, preview, download,
// regeneration and extension handoff converge on the same cache identity.
// Internal compatibility identifiers (jobId, externalId, id) stay untouched.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DASH = fs.readFileSync(path.join(ROOT, 'app/dashboard/page.js'), 'utf8')
const ROUTE = fs.readFileSync(path.join(ROOT, 'app/api/[[...path]]/route.js'), 'utf8')

test('dashboard prepTailoredJobId chain is preserved', () => {
  assert.match(DASH, /prepApplication\?\.tailoredJobId/)
  assert.match(DASH, /prepJob\?\.tailoredJobId/)
  assert.match(DASH, /prepJob\?\.id/)
  assert.match(DASH, /prepApplication\?\.jobId/)
  assert.match(DASH, /prepApplication\?\.externalId/)
  assert.match(DASH, /prepApplication\?\.id/)
})

test('dashboard runAssistant tailoredJobId chain is preserved', () => {
  // Must prefer tailoredJobId, then jobId, then externalId, then id.
  const idxTailored = DASH.indexOf("app.tailoredJobId || app.jobId || app.externalId || app.id")
  assert.ok(idxTailored > 0, 'runAssistant chain must be present')
})

test('apply-now persists both jobId and tailoredJobId equal to job.id', () => {
  assert.match(ROUTE, /jobId: job\.id,/)
  assert.match(ROUTE, /tailoredJobId: job\.id,/)
})

test('tailored-cv route cache key uses jobId (canonical)', () => {
  const TC = fs.readFileSync(path.join(ROOT, 'app/api/tailored-cv/route.js'), 'utf8')
  assert.match(TC, /findOne\(\{ clerkId: userId, jobId \}\)/)
  assert.match(TC, /findOne\(\{ clerkId: userId, jobId: job\.id \}\)/)
})

test('no job-URL priority is silently changed: resolveApplicationUrl still prefers externalId then jobUrl', () => {
  assert.match(DASH, /if \(app\.externalId\) \{/)
  assert.match(DASH, /if \(app\.jobUrl && isValidJobUrl\(app\.jobUrl\)\)/)
})