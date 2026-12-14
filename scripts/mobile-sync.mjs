#!/usr/bin/env node
/**
 * scripts/mobile-sync.mjs — prepare the Capacitor native shells.
 *
 * The web app is a Next.js server-rendered product, so the native
 * shell cannot be built from static files. Instead it loads the
 * deployed site through `server.url` in capacitor.config.json — the
 * standard Capacitor "remote URL" pattern for SSR apps.
 *
 * This script:
 *   1. resolves the app URL (MOBILE_APP_URL, else NEXT_PUBLIC_BASE_URL)
 *   2. refuses http:// URLs (iOS ATS and Android cleartext block them,
 *      and a demo should never ship over plain http)
 *   3. writes `server.url` into capacitor.config.json
 *   4. runs `cap sync` so android/ and ios/ pick up the config
 *
 * Usage:
 *   MOBILE_APP_URL=https://jobbpiloten.se yarn mobile:sync
 *   yarn mobile:sync --android        # sync + open Android Studio
 *   yarn mobile:sync --ios            # sync + open Xcode
 *   yarn mobile:sync --clear          # remove server.url (offline shell)
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const CONFIG_PATH = join(ROOT, 'capacitor.config.json')

const args = process.argv.slice(2)
const openAndroid = args.includes('--android')
const openIos = args.includes('--ios')
const clear = args.includes('--clear')

const rawUrl = (process.env.MOBILE_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || '').trim()

const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
config.server = config.server || {}

if (clear) {
  delete config.server.url
  console.log('[mobile-sync] cleared server.url — shell will load www/index.html')
} else {
  if (!rawUrl) {
    console.error(
      '[mobile-sync] No app URL.\n' +
        '  Set MOBILE_APP_URL=https://your-deployed-domain (or NEXT_PUBLIC_BASE_URL).\n' +
        '  Use --clear to remove a previously configured URL.',
    )
    process.exit(1)
  }
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    console.error(`[mobile-sync] Not a valid URL: ${rawUrl}`)
    process.exit(1)
  }
  if (parsed.protocol !== 'https:') {
    console.error(
      `[mobile-sync] Refusing ${parsed.protocol} — the native shells require https.\n` +
        '  iOS App Transport Security and Android cleartext policies both block plain http.',
    )
    process.exit(1)
  }
  config.server.url = parsed.origin
  console.log(`[mobile-sync] server.url = ${parsed.origin}`)
}

writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n')

function run(cmd, cmdArgs) {
  console.log(`[mobile-sync] ${cmd} ${cmdArgs.join(' ')}`)
  execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' })
}

const cap = join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'cap.cmd' : 'cap')

run(cap, ['sync'])

if (openAndroid) run(cap, ['open', 'android'])
if (openIos) run(cap, ['open', 'ios'])

console.log('[mobile-sync] done')
