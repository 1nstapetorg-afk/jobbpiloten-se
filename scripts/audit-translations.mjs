#!/usr/bin/env node
/**
 * scripts/audit-translations.mjs — find `t('a.b.c')` calls whose key is
 * missing from the Swedish and/or English dictionary.
 *
 * A missing key makes `createTranslator` (lib/i18n/translate.js) return
 * the raw dotted path, so the user sees literally `dashboard.nowShowing`
 * on screen. That is the single most common "translation error" in this
 * app, and it is invisible to the type checker because t() takes a
 * string.
 *
 * Usage:
 *   node scripts/audit-translations.mjs           # report
 *   node scripts/audit-translations.mjs --strict  # exit 1 on any finding
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const STRICT = process.argv.includes('--strict')

const sv = (await import(`${ROOT}/lib/i18n/locales/sv.js`)).default
const en = (await import(`${ROOT}/lib/i18n/locales/en.js`)).default

function flatten(obj, prefix = '', out = {}) {
  for (const k of Object.keys(obj)) {
    const v = obj[k]
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out)
    else out[key] = v
  }
  return out
}

const svFlat = flatten(sv)
const enFlat = flatten(en)

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'android', 'ios', 'www', 'tests', 'scripts'])

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, files)
    else if (/\.(js|jsx|mjs)$/.test(entry)) files.push(full)
  }
  return files
}

// Matches t('a.b') / t("a.b", ...) but not t(`...`) templates (those
// are reported separately as "dynamic" so a human can eyeball them).
const CALL_RE = /\bt\(\s*(['"])([A-Za-z0-9_.-]+)\1/g

const missingSv = new Map()
const missingEn = new Map()
const dynamic = new Map()

for (const file of walk(ROOT)) {
  const src = readFileSync(file, 'utf8')
  const rel = relative(ROOT, file)
  const lines = src.split('\n')

  lines.forEach((rawLine, i) => {
    // Skip whole-line comments — several files mention `t('a.b.c')` in
    // JSDoc/`//` prose, and those keys are examples, not real calls.
    if (/^\s*(\/\/|\*|\/\*)/.test(rawLine)) return
    const line = rawLine
    if (!/\bt\(/.test(line)) return
    // Dynamic / template keys — can't be verified statically.
    const dyn = line.match(/\bt\(\s*`([^`]*)`/g)
    if (dyn) {
      for (const d of dyn) {
        const k = d.replace(/^t\(\s*`/, '').replace(/`$/, '')
        if (!dynamic.has(k)) dynamic.set(k, [])
        dynamic.get(k).push(`${rel}:${i + 1}`)
      }
    }
    for (const m of line.matchAll(CALL_RE)) {
      const key = m[2]
      if (!key.includes('.')) continue // t('sv') style single tokens aren't dict paths
      if (!(key in svFlat)) {
        if (!missingSv.has(key)) missingSv.set(key, [])
        missingSv.get(key).push(`${rel}:${i + 1}`)
      }
      if (!(key in enFlat)) {
        if (!missingEn.has(key)) missingEn.set(key, [])
        missingEn.get(key).push(`${rel}:${i + 1}`)
      }
    }
  })
}

function report(title, map) {
  console.log(`\n=== ${title} (${map.size}) ===`)
  if (map.size === 0) {
    console.log('  none')
    return
  }
  for (const [key, where] of [...map.entries()].sort()) {
    console.log(`  ${key}`)
    for (const w of where.slice(0, 4)) console.log(`      ${w}`)
    if (where.length > 4) console.log(`      … +${where.length - 4} more`)
  }
}

report('t() keys MISSING from sv.js (renders raw key path)', missingSv)
report('t() keys MISSING from en.js (falls back to Swedish)', missingEn)
report('Dynamic t(`…`) keys (verify by hand)', dynamic)

const total = missingSv.size + missingEn.size
if (STRICT && total > 0) process.exit(1)
