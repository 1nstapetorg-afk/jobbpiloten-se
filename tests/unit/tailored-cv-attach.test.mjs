// tests/unit/tailored-cv-attach.test.mjs
//
// Static + behavioural locks for the auto-attach half of "Skräddarsytt
// CV" (Part 3):
//
//   • the content script injects the PDF with a DataTransfer, because
//     that is the only way to set an <input type="file"> from page JS
//   • both `input` and `change` are dispatched (ATS frameworks differ)
//   • the failure path is LOUD: a toast with a one-click download, no
//     silent hang
//   • attach success/failure is logged for the future attach-rate metric
//   • the dashboard hands the bytes over on "Gå till ansökningen"

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const CONTENT = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf-8')
const HOOK = fs.readFileSync(path.join(ROOT, 'hooks/useTailoredCv.js'), 'utf-8')
const DASHBOARD = fs.readFileSync(path.join(ROOT, 'app/dashboard/page.js'), 'utf-8')

// Extract a top-level function by anchored name + 0-indent close brace.
function extractFn(source, name) {
  const re = new RegExp(`^function ${name}\\([^)]*\\)\\s*\\{[\\s\\S]+?^\\}`, 'm')
  return source.match(re)?.[0] || null
}

test('content script: the attach message type is wired into the message listener', () => {
  assert.match(CONTENT, /CV_ATTACH_MESSAGE_TYPE = 'JOBBPILOTEN_ATTACH_CV'/)
  assert.match(CONTENT, /data\.type === CV_ATTACH_MESSAGE_TYPE/)
  assert.match(CONTENT, /handleAttachCvRequest\(data\.payload\)/)
})

test('content script: the pending payload is persisted for the job tab', () => {
  assert.match(CONTENT, /pendingCvAttachment: 'jobbpiloten_pendingCvAttachment'/)
  assert.match(CONTENT, /chrome\.storage\.local\.set\(\{ \[STORAGE_KEYS\.pendingCvAttachment\]: record \}\)/)
  assert.match(CONTENT, /chrome\.storage\.local\.get\(\[STORAGE_KEYS\.pendingCvAttachment\]\)/)
})

test('content script: DataTransfer injection is the only file-input route', () => {
  assert.match(CONTENT, /new DataTransfer\(\)/)
  assert.match(CONTENT, /dt\.items\.add\(file\)/)
  assert.match(CONTENT, /input\.files = dt\.files/)
  assert.match(CONTENT, /new Event\('input', \{ bubbles: true \}\)/)
  assert.match(CONTENT, /new Event\('change', \{ bubbles: true \}\)/)
})

test('content script: BOTH failure modes toast a manual download (no silent hang)', () => {
  // (a) a file input was found but the injection threw
  assert.match(CONTENT, /injection_failed/)
  assert.match(CONTENT, /Kunde inte bifoga CV:t automatiskt/)
  // (b) no file input appeared within the timeout window
  assert.match(CONTENT, /no_file_input/)
  assert.match(CONTENT, /Ladda ner CV:t och dra in det manuellt/)
  // Both carry the one-click download action.
  assert.match(CONTENT, /\{ label: 'Ladda ner CV:t', href \}/)
  // The wait is bounded by a real timeout constant, not an infinite poll.
  assert.match(CONTENT, /CV_ATTACH_TIMEOUT_MS = 8000/)
})

test('content script: attach success/failure is logged for the rate metric', () => {
  assert.match(CONTENT, /name: 'extension_cv_attach'/)
  assert.match(CONTENT, /ok: ok \? 1 : 0/)
  assert.match(CONTENT, /\/api\/track/)
})

test('dashboard: "Gå till ansökningen" hands the tailored PDF to the extension', () => {
  assert.match(HOOK, /type: 'JOBBPILOTEN_ATTACH_CV'/)
  assert.match(HOOK, /base64: doc\.pdfBase64/)
  assert.match(HOOK, /downloadUrl: `\$\{window\.location\.origin\}\/api\/tailored-cv\/pdf\?jobId=/)
  assert.match(DASHBOARD, /tailored\.attachToExtension\(prepTailoredDoc\)/)
})

// ---------- Behavioural: the injection helper itself ----------

test('behaviour: injectFileIntoInput sets files + dispatches both events', () => {
  const source = extractFn(CONTENT, 'injectFileIntoInput')
  assert.ok(source, 'injectFileIntoInput must exist as a top-level function')
  const calls = { input: 0, change: 0 }
  const sandbox = {
    DataTransfer: class {
      constructor() { this.items = { add() {} }; this.files = ['injected-file'] }
    },
    Event: class {
      constructor(type) { this.type = type }
    },
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)

  const input = {
    files: null,
    dispatchEvent(ev) {
      if (ev.type === 'input') calls.input += 1
      if (ev.type === 'change') calls.change += 1
      return true
    },
  }
  assert.equal(sandbox.injectFileIntoInput(input, { name: 'cv.pdf' }), true)
  assert.deepEqual(input.files, ['injected-file'])
  assert.equal(calls.input, 1)
  assert.equal(calls.change, 1)
})

test('behaviour: injectFileIntoInput reports false instead of throwing', () => {
  const source = extractFn(CONTENT, 'injectFileIntoInput')
  const sandbox = {
    DataTransfer: class { constructor() { throw new Error('blocked') } },
    Event: class {},
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  assert.equal(sandbox.injectFileIntoInput({ files: null }, { name: 'cv.pdf' }), false)
  assert.equal(sandbox.injectFileIntoInput(null, null), false)
})
