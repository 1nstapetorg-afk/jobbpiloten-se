# JobbPiloten — Current Project Status (for consultant handoff)

**Generated:** 2026-12-11 (Rounds 98–99 verification)
**Branch:** main · latest commit `dfc019d` (Round-96) · **working tree has uncommitted Round-97 + 98–99 changes**
**Test baseline:** 1509 unit tests (1506 pass / 0 fail / 3 skipped); `yarn verify` green; i18n audit strict exit 0; `yarn build` green; full E2E run per spec file at one worker: 98 passed / 1 mode-conditional skip / 0 failed across 28 files (2026-12-11).

---

## 1. What it is

JobbPiloten ("Job Pilot") is a subscription-based Swedish SaaS that helps job-seekers apply faster. The AI finds matching jobs from Arbetsförmedlingen (Swedish public employment service), writes a Swedish cover letter, and the user reviews + sends manually. Includes a monthly Aktivitetsrapport PDF for Arbetsförmedlingen. Three-tier pricing (Basic/Professional/Elite × month/year), Stripe test mode only.

Core promise: "AI förbereder, du skickar" — AI prepares, you send. The app never sends an application on the user's behalf.

## 2. Tech stack

- Framework: Next.js 15.5.16 (App Router, **JavaScript/JSX, not TypeScript**). `jsconfig.json`.
- DB: MongoDB via native `mongodb` driver (6.6.0). Shared self-healing singleton `lib/mongo.js` (`getDb()`). NO Prisma/Mongoose.
- Styling: Tailwind 3.4 + shadcn/ui + lucide-react + framer-motion + next-themes. Sonner toasts.
- Auth: Clerk 7.5.13 with **demo-mode fallback** when keys are placeholder (`lib/clerk-config.js`, `lib/auth.js#getDemoUserId`, `hooks/useAuth.js`). Demo cookie `demoUserId`.
- Payments: Stripe 22.3.0, API version `2025-06-30.basil`, test mode only (no `sk_live_`/`pk_live_`). 6 price IDs from env.
- AI: Groq primary (`qwen/qwen3.8-27b`), fallbacks OpenAI → Emergent → OpenRouter (Anthropic proxy). `lib/groq.js`. Rule-based template fallback.
- PDF: pdf-lib (Aktivitetsrapport, 5 avatars ported to draw calls). pdfjs-dist (client preview, externalized in next.config).
- Push: web-push + VAPID, custom SW `public/service-worker.js`.
- Cron: Vercel Cron twice daily `0 7` + `0 13` UTC (`vercel.json`).
- Package manager: Yarn 1 (classic). Never npm (resolutions pin lodash/postcss).
- Testing: `node --test` via `scripts/run-unit-tests.mjs` (1478 tests, 78+ files); Playwright E2E (`tests/e2e/`, ~83 specs).

## 3. Directory map

- `app/` — Next.js App Router. Pages: `/`, `/dashboard`, `/onboarding`, `/settings`, `/extension-install`, `/test-form`, `/privacy`, `/terms`, `/legal/cookies`, `/sign-in`, `/sign-up`, `/extension-auth`. API catch-all `app/api/[[...path]]/route.js` plus dedicated routes: `upload-cv`, `email-preview`, `email-draft`, `cv-pdf`, `cv-ocr` (stub 501), `health`, `public/stats`, `cron`, `webhooks/stripe`, `extension/*`.
- `lib/` — `mongo.js`, `groq.js`, `auth.js`, `siteConfig.js`, `utils.js`, `cv-extract.js`, `cv-ocr.js`, `field-taxonomy.js`, `analytics.js`, `dashboard-helpers.js`, `scrapers/`, `i18n/` (config, locales sv/en, legal, taxonomy-labels, translate, server).
- `components/` — shadcn UI + `DashboardCards.jsx`, `CVFileUpload.jsx`, `IndustryFieldsForm.jsx`, `InteractiveDemo.jsx`, `LanguageProvider.jsx`, `LanguageSwitcher.jsx`, `CookieConsent.jsx`, `DemoBanner.jsx`, `InstallBanner.jsx`, `UserMenu.jsx`.
- `extension/` — Chrome MV3 extension (v1.0.0): `manifest.json`, `background.js`, `content.js`, `popup.js`, `lib/dashboard-url-resolver.js`, `CSP.md`.
- `android/`, `ios/` — Capacitor native shells (server.url → deployed site; `www/index.html` offline fallback).
- `tests/unit/` — 100+ `.test.mjs` (node --test). `tests/e2e/` — Playwright.
- `scripts/` — run-unit-tests, run-dev, package-extension, validate-extension, lint-*, audit-translations, mobile-sync, e2e.sh.

## 4. Completed feature surface (high level)

Landing (hero, pricing 3 tiers w/ monthly/annual toggle, FAQ, Beta badge), onboarding (4-step, auto-prefill from Clerk, industry taxonomy), dashboard (stats, applications table, filter tabs, cron logs, "Lediga jobb", AI modal, Aktivitetsrapport), AI cover letter generation + regenerate, mark applied/confirmed, star saved, 3-tier URL fallback for "Öppna ansökningssida", PDF report, auto-seed 12 historic applications, Stripe checkout + portal, AF OpenAPI scraping + multi-source waterfall (AF + Ledigajobb + Jobbland, dedupe, killswitches), twice-daily cron push, web-push opt-in, CV upload with LLM-vision OCR + structured field extraction + editable review panel, settings industry form, Tier-3 rare-field answers, extension auto-fill + AI answers + email composer, i18n sv+en (LanguageProvider, LanguageSwitcher), legal pages, cookie consent, mobile safe-area CSS, Capacitor sync, Android signing scaffold.

## 5. Round-96 (latest) — what it did

- Fixed signed-out 404s (middleware redirect).
- Added missing `demo.*` translations.
- Removed emoji/joke prices; unified brand colors to slate.
- Trimmed locales to sv+en only.
- Added mobile safe-area CSS + Capacitor sync, Android signing scaffold.
- Added release-gate scripts: `verify`, `i18n:audit:strict`, `prebuild`.

## 6. Known open items / external blockers

- Chrome extension not published to CWS (sideload works). Set `NEXT_PUBLIC_EXTENSION_PUBLISHED=1` + store URL when live.
- Real Stripe price IDs must be pasted into `.env` (placeholders).
- Deploy to Vercel; verify cron triggers 09:00.
- Cron smoke test (curl + push arrival).
- Send invites (~30 people).
- VAPID keys: soft-launch pair committed; regenerate for prod domain.
- DNS: `jobbpiloten.se` still points at IONOS (217.160.0.75) instead of Vercel — ERR_SSL_PROTOCOL_ERROR in prod. Fix DNS A record → 76.76.21.21.
- `/api/public/stats` 401 regression: **verified fixed** (2026-11-21). Early-return sits above `requireAuth(req)` in the catchall route; `public-stats.test.mjs` 8/8 pass.

## 7. Intentional non-features (do NOT "fix")

- `/api/cv-ocr` returns 501 by design; real OCR is `lib/cv-ocr.js` (LLM vision). tesseract.js rejected.
- Ledigajobb.se + Jobbsafari → pre-filled search URL (robots.txt blocks crawl). Ledigajobb/Jobbland ARE scraped.
- Cron in UTC not Stockholm.
- `hashShort` is NOT a privacy primitive; logs use `truncate(value,40)`.
- `next.config.js` has NO `output: 'standalone'` (locked by test).
- Stale `.next` chunk bug → `rm -rf .next && yarn build`.

## 8. Key invariants / gotchas for any change

- JS not TS; Yarn not npm.
- Auth: `requireAuth(req)` always pass request object.
- Mongo: use `lib/mongo.js#getDb()`, never instantiate MongoClient in routes.
- LLM: provider chain GROQ→OPENAI→EMERGENT→OPENROUTER; `generateCoverLetter` single entry.
- i18n: `LanguageProvider` + `useTranslation`; sv+en only. Run `yarn i18n:audit:strict` after text changes.
- Scope lint: `yarn lint:scope` (lib only).
- Async lint: `yarn lint:await-async` (extension).
- Field patterns lint: `yarn lint:field-patterns` (73 entries / 70 profileKeys).
- `useCallback` on settings `load` — removing causes infinite re-render.
- `app/dashboard/page.js.bak-final`, `jobbpiloten-complete-backup.zip`, `last_response.txt` should not be committed.

## 9. Quick commands

```
yarn dev                 # dev server (NODE_OPTIONS max-old-space 2048)
yarn build               # production build
yarn test:unit           # 1478 tests, ~28s
yarn verify              # i18n strict + scope + await-async + field-patterns
yarn release:check       # verify + test:unit
yarn test:e2e            # Playwright (needs Mongo + dev server)
yarn package:extension   # validate + lint + zip (CWS)
yarn mobile:sync         # Capacitor sync (needs MOBILE_APP_URL=https)
```

## 10. Round-97 (2026-12-07) — landing parity, universal auto-fill, i18n sweep, health pass

### Pre-flight note (read this first)
`PROJECT_STATUS_CURRENT.md` claimed a **clean working tree**, but 16 files were
already modified when Round-97 started. They are uncommitted Round-96-followup
hydration/SSR fixes (`suppressHydrationWarning` on the shared UI primitives,
UTC date formatting, Confetti + NextCronBanner SSR-safety, deferred content.js
scanning, `?demo=1` sign-in fallback). They were **kept as-is** and are part of
the current diff. The baseline `yarn release:check` was green before any edit.

### Task 1 — landing now uses the dashboard's visual language
`app/page.js` only (no new components):
- Page surface `bg-slate-50` (was `bg-white`), dashboard nav treatment
  (`bg-white/80 backdrop-blur-md` + slate border), brand tile switched to the
  dashboard's `from-indigo-600 to-blue-600` gradient.
- Glassmorphism throughout: stats band, testimonials, how-it-works cards,
  pricing cards, FAQ accordion, waitlist and footer all use
  `bg-white/70 + border-slate-200/70 + backdrop-blur-md + shadow-card`
  (the dashboard's Round-94 shadow utilities from `app/globals.css`).
- CTA block now reuses the dashboard hero's indigo gradient + blurred orbs.
- Typography scale + `bg-slate-900` / `bg-white text-indigo-700` buttons match
  the dashboard.
- `dark:` variants added to every surface (the dashboard itself has **none** —
  see the flags below). Light mode is pixel-consistent with the dashboard.
- Copy untouched: still 100% `t()` strings, Beta badge unchanged, no emoji.

### Task 2 — extension fills every field it safely can
`extension/content.js`, `extension/popup.js`, `extension/popup.html`,
`lib/field-taxonomy.js`, `extension/lib/field-taxonomy.js`:
- New FIELD_PATTERNS coverage for Swedish recruiter forms: `Bostadsort`
  (folded into the `city` entry — it had no word boundary before the `ort`
  suffix), `tillträde` (folded into `answers.availability`), plus two new
  entries for `Nuvarande sysselsättning` (Student/Extra/Heltid/Arbetssökande)
  and `Senaste anställning` (radio date ranges) using a new `kind: 'choice'`
  dispatch → `clickChoiceOption()` (clicks the option whose label matches the
  stored profile value, deduped per question group).
- **Universal remainder pass** (`fillRemainingFields`): after the label table,
  every remaining visible `input/textarea/select` is either filled from a
  semantic signal (`type=email|tel|url`, `autocomplete=name|given-name|
  family-name|postal-code|address-line1|address-level2`), inferred
  (`bostadsort` ← parsed address city; `senaste anställning` ← a year range
  found in the CV text), queued for the existing AI batch, or painted so it is
  never silently skipped. Bare radio/checkbox groups are flagged, never
  auto-ticked, unless they go through the existing boolean/multiselect/consent
  paths.
- **HARD RULE enforced in code**: `personnummer`/bank identifiers
  (`ssn`, `bankgiro`, `plusgiro`, `iban`, `kontonummer`) hit a regex gate that
  paints `manual_required` and writes nothing. There is no code path that
  invents digits.
- New paint states: `inferred` (dotted indigo — derived, please verify) and
  `manual_required` (solid red — sensitive, fill it yourself), each with a
  Swedish `title` for screen readers.
- UX: `fillAll()` writes `jobbpiloten_fillSummary` (`{filled, reviewNeeded,
  flagged:[{ref,label,status}]}`) and the toast now reads
  **"N fält ifyllda, M kräver din granskning"**. The popup renders the same
  sentence plus one deep-link per flagged field; clicking it sends
  `JOBBPILOTEN_FOCUS_FIELD` and the content script scrolls to + focuses the
  field via a `data-jobbpiloten-ref` attribute (survives host re-renders).
- Taxonomy: new `RECRUITER_FIELDS` registry (id, profile key, label, type,
  options, `sensitive`) in `lib/field-taxonomy.js`, mirrored as
  `recruiterFields` in the bundled extension copy.
- `yarn lint:field-patterns` → **OK, 75 entries / 71 profileKeys, no drift**.
  The two entry-count locks (73 → 75) were updated in the same change, which is
  the workflow their own failure message prescribes — no assertion was weakened.

### Task 3 — i18n gaps closed
- **The actual screenshot-3 bug**: `/api/public/stats` returns
  `appsCountDisplayText` with the Swedish label baked in ("4 530 personliga brev
  skrivna"), and the landing rendered that string verbatim. The landing now
  formats `appsCount` with `Intl.NumberFormat(locale)` and pairs it with
  `t('landing.stats.letters')`. The API contract (and its privacy floor tests)
  is unchanged.
- Landing, footer and FAQ audited: every visible string was already `t()`.
- Dashboard: 10 hardcoded strings/attributes moved to `dashboard.*`
  (`prepare`, `footerTerms`, `labelCompany`, `labelSource`, `markApplied`,
  `disconnectPaused`, `matchOnLocationTitle`, plus the settings aria/title).
- Settings: 21 hardcoded strings/attributes moved to `settings.*` (page title,
  subtitle, account badge, empty states, job/industry labels, placeholders,
  push/delete buttons, phrase-mismatch error, avatar aria-labels).
- Onboarding contained none. sv values are byte-identical to the old literals,
  so Swedish rendering and e2e text selectors are unaffected.
- `yarn i18n:audit:strict` → **exit 0** (0 missing in sv, 0 missing in en).

### Task 4 — health pass
- **Dead code removed**: `app/error.tsx` and `app/global-error.tsx` — template
  leftovers duplicating the project's `error.jsx` / `global-error.jsx` (a
  project that is JS-only). No test referenced them.
- **Build warnings**: `yarn build` exits 0. The only warning is the pre-existing
  `MODULE_TYPELESS_PACKAGE_JSON` notice from `scripts/audit-translations.mjs`
  importing `sv.js`; no React/Next/hydration warnings.
- **Layout shift**: landing stat numbers use `tabular-nums` and the band has a
  fixed card geometry, so the client fetch does not reflow the page.
- **Loading/empty states**: dashboard skeleton, settings skeletons and landing
  stat placeholder fallback all present; nothing added.
- **Server vs client**: every non-interactive page (`/privacy`, `/terms`,
  `/legal/cookies`, `/extension-privacy`, `/robots.txt`, `/sitemap.xml`) is
  already a 176 B server component. `/` must stay `'use client'` (state machine
  + pricing toggle + 4 effects).

### Gates (2026-12-07)
```
yarn lint:field-patterns     OK — 75 entries / 71 profileKeys, no drift
yarn lint:await-async        OK — no violations
yarn validate:extension      OK with 1 expected warning (4 .md files)
yarn i18n:audit:strict       exit 0 (0 sv / 0 en missing)
yarn test:unit               1478 pass / 0 fail / 3 skipped
yarn build                   exit 0
```

---

## 11. Round-98/99 — “Skräddarsytt CV per ansökan” + verification pass

### Feature
- **Generation core** `lib/tailored-cv.js`: one entry point `tailorCv()`.
  Produces a per-ad CV from the candidate's own uploaded CV + profile only.
  Hard honesty gate after generation: `extractUnsupportedClaims()` drops any
  summary/bullet carrying an employer, title, year, number or skill absent
  from the source; unsupported skills are removed; personnummer-shaped
  strings are scrubbed in every field (`stripSensitiveIds`). Unmet ad
  requirements are recomputed from the ad (`lib/hard-requirements.js`) and
  reported in `unmetRequirements`, never added to the CV.
- **Deterministic fallback** `fallbackTailoredCv()` (reorders the candidate's
  own sentences by relevance) when no LLM key is configured, the model
  returns prose, or the gate rejects everything.
- **API** `app/api/tailored-cv/route.js`: GET cached doc, POST generate once
  (NDJSON stream of real stages `reading → matching → tailoring → rendering`),
  `regenerate: true` / DELETE bust the cache. `app/api/tailored-cv/pdf/route.js`
  serves the stored PDF. Cache key is `(clerkId, jobId)` in `tailored_cvs`.
- **Client** `hooks/useTailoredCv.js` (state machine, per-job cache, extension
  hand-off via `JOBBPILOTEN_ATTACH_CV`, per-job dismissed-requirement
  localStorage) + `TailoredCvOverlay.jsx`, `TailoredCvModal.jsx`,
  `RequirementNoticeModal.jsx`. Dashboard wires the assistant run, the
  “Skräddarsytt CV” button in the prep modal, the “Förbered” requirement
  guard and the no-CV upload prompt.
- **Extension** `content.js` accepts the tailored PDF and injects it into the
  posting's file input (manual-download fallback on both failure modes).
- **PDF** `lib/cv-pdf.js` renders the shared CV template; `/api/cv-pdf` now
  reuses it.

### Other changes in this diff
- Dashboard: friendly empty-stats state for fresh accounts, brand-tinted
  hero, translated aria/title strings.
- Settings: cards grouped into collapsible sections
  (`settings-section-<id>` headers); e2e helper
  `tests/e2e/_helpers/settingsSections.js`.
- e2e infra: `_helpers/serverEnv.js` hydrates `.env` for specs that assert
  server-side decisions; per-test auth fixture hardening.
- Removed template leftovers `app/error.tsx` / `app/global-error.tsx`.

### Gates (2026-12-11)
```
yarn i18n:audit:strict     exit 0 (0 sv / 0 en missing)
yarn lint:scope            OK
yarn lint:await-async      OK
yarn lint:field-patterns   OK — 75 entries / 71 profileKeys
yarn test:unit             1509 tests · 1506 pass / 0 fail / 3 skipped
yarn build                 exit 0
PLAYWRIGHT_WORKERS=1 tests/e2e/tailored-cv.spec.js   6/6 pass
```

### E2E determinism
Local E2E now defaults to one worker (`playwright.config.js`:
`CI ? 2 : 1`); CI keeps its two-worker semantics and an explicit
`PLAYWRIGHT_WORKERS` still wins. The two previously intermittent
tailored-CV tests were made race-free rather than relaxed: the overlay
spec records every stage testid and the `role` attribute via a
MutationObserver at mount (the overlay auto-closes 900 ms after `done`),
and the regenerate spec counts POSTs to `/api/tailored-cv` instead of
re-asserting a modal that never closes. Temporary debug specs
(`zz-tmp-*.spec.js`) were removed.

## 12. Round-97 — flagged for your review (no action taken)

1. **Unused-looking dependencies — approve one by one before removal.**
   Zero package imports found: `@hookform/resolvers`, `@tanstack/react-table`,
   `axios`, `date-fns`, `dayjs`, `lodash`, `swr`, `uuid`, `docx`.
   Verified USED (dynamic imports my first scan missed): `mammoth`, `pdfjs-dist`,
   `@napi-rs/canvas`, `@capgo/capacitor-inappbrowser`.
   Removing the first eight would also let 25 unused `components/ui/*` shadcn
   primitives go (`alert-dialog, alert, aspect-ratio, breadcrumb, calendar,
   carousel, chart, collapsible, command, context-menu, drawer, hover-card,
   input-otp, menubar, navigation-menu, pagination, popover, radio-group,
   resizable, scroll-area, sidebar, slider, tabs, toast, toggle-group`).
   `components/ui/sidebar.jsx` also carries the uncommitted Round-96 hydration
   fix, so deleting it is a small loss of work.
2. **Dark mode parity.** The brief asked for "next-themes dark/light support
   matching the dashboard", but the dashboard has **zero** `dark:` classes
   (`ThemeProvider` runs with `defaultTheme="light"` and there is no theme
   toggle anywhere). The landing now has working `dark:` variants while the
   dashboard does not — so in dark mode the two surfaces differ. Either add
   `dark:` to the dashboard next round, or drop the landing's dark variants for
   strict parity. Light mode already matches exactly.
3. **Personnummer persistence.** The HARD RULE is enforced (never fabricated),
   but "save it so it's automatic next time" needs a product/security decision:
   `lib/extension-profile.js` deliberately excludes `personalNumber` from the
   safe profile. Nothing was relaxed. If you approve storing it, it needs its
   own opt-in field + API validation, not a quiet addition.
4. **Remaining hardcoded Swedish in settings** is now reduced to strings that
   are concatenated with inline markup (`<strong>`/`<em>` inside the sentence,
   e.g. the delete-account warning and the CV-summary notice). Those need
   split keys + a copy review, so they were left for a follow-up rather than
   half-translated.

## 13. Files to read first

`PROJECT_STATUS.md` (full narrative, ~73K), `HANDOFF.md` (~91K, sections 0-8), `PROJECT_SUMMARY.md`, `TESTING.md`, `README.md`. This file is the concise consultant brief.
