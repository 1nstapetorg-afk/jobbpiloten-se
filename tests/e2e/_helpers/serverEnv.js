// tests/e2e/_helpers/serverEnv.js
//
// The Playwright runner process does NOT load Next.js's `.env` — only the
// dev server does. Specs that assert a SERVER-side mode decision must
// therefore hydrate the same variables the server read, or they end up
// asserting the wrong branch (Round-99: auth-contract hard-coded the
// demo-mode 401 message and failed on any .env carrying real Clerk
// keys, even though the server correctly answered "Unauthorized").
//
// Minimal, dependency-free parser: `KEY=value`, optional surrounding
// quotes, `#` comments, blank lines. Existing `process.env` values win
// unless the file is `.env.local` (Next gives `.env.local` precedence,
// so the helper mirrors that ordering).
//
// Usage:
//   import { loadServerEnv } from './_helpers/serverEnv'
//   loadServerEnv()
//   import { isClerkConfiguredServer } from '../../lib/clerk-config.js'

import fs from 'node:fs'
import path from 'node:path'

let loaded = false

export function loadServerEnv() {
  if (loaded) return
  loaded = true
  // `process.cwd()` is the project root whenever Playwright is invoked
  // from the repo (the documented `yarn test:e2e` path). `import.meta`
  // cannot be used here: this file is transpiled in CJS context and
  // Playwright rejects `import.meta.url` with "Cannot use 'import.meta'
  // outside a module".
  const root = path.resolve(process.cwd())
  // Order matters: `.env.local` overrides `.env` (Next.js precedence).
  for (const [file, override] of [['.env', false], ['.env.local', true]]) {
    let raw
    try {
      raw = fs.readFileSync(path.join(root, file), 'utf-8')
    } catch (_) {
      continue // file absent — fine
    }
    for (const line of raw.split('\n')) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
      if (!match) continue
      const key = match[1]
      let value = match[2].trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (override || process.env[key] === undefined) process.env[key] = value
    }
  }
}
