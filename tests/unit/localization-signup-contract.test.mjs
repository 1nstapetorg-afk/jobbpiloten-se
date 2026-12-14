import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const acorn = require('acorn')

const localeCodes = ['sv', 'en']
const dictionaries = Object.fromEntries(await Promise.all(
  localeCodes.map(async (locale) => [locale, (await import(`../../lib/i18n/locales/${locale}.js`)).default]),
))

const activeKeys = {
  onboarding: [
    'createProfile', 'stepOf', 'back', 'saving', 'step1', 'step2', 'step3', 'step4',
    'jobTitles', 'experience', 'chooseLevel', 'junior', 'mid', 'senior', 'industry',
    'chooseIndustry', 'locations', 'locationsPh', 'salaryMin', 'salaryMax', 'fullName',
    'chooseWorkType', 'onsite', 'employmentType', 'salaryLine', 'finish', 'next',
    'previewEmail', 'generatePreview', 'errIndustry', 'errName', 'errRetry', 'errServer',
    'avoidIndustries', 'questionsFor', 'jobTitlesPh', 'industryHelp', 'personalNumber',
    'address', 'phone', 'linkedIn', 'portfolio', 'workPreference', 'remote', 'hybrid',
    'uploadCv', 'uploadCvHelp', 'settingsLink', 'summary', 'jobTitlesLine', 'experienceLine',
    'locationLine', 'notSpecified', 'employmentLine', 'allEmploymentTypes', 'saveSuccess',
    'saveFailed', 'generating', 'previewDescription', 'shortCvWarning',
  ].map((key) => `onboarding.${key}`),
  dashboard: [
    'findJobs', 'assistantLabel', 'heroTitle', 'heroSub', 'runAssistant', 'assistantWorking',
    'afReady', 'afReadyTitle', 'afMissing', 'afMissingTitle', 'cronTitle', 'cronDesc',
    'cronRun', 'cronRunning', 'manualTrigger', 'recentLogs', 'reason', 'errLabel', 'pushTitle',
    'pushDesc', 'pushActive', 'pushInactive', 'pushEnable', 'pushDisable', 'reportTitle',
    'reportDesc', 'appliedThisPeriod', 'downloadPdf', 'jobsTitle', 'jobsDesc', 'tabAll',
    'tabNotApplied', 'tabApplied', 'tabSaved', 'tabEmail', 'viewAll', 'adjustPrefs', 'keepAll',
    'backToLocations', 'applicationsHistory', 'filterApplications', 'openSettings',
    'emptyAllTitle', 'emptyAllSub', 'emptyNotAppliedTitle', 'emptyNotAppliedSub',
    'emptyAppliedTitle', 'emptyAppliedSub', 'emptySavedTitle', 'emptySavedSub', 'statSavedLabel',
    'statSavedHint', 'statMonthLabel', 'statMonthHint', 'statTotalLabel', 'statTotalHint',
    'statConfirmedLabel', 'statConfirmedHint', 'paceComplete', 'paceCompleteSub', 'paceOnTrack',
    'paceBehind', 'paceBehindSub', 'paceSub', 'paceSubBehind', 'paceDisclaimer',
    'afComplianceAria', 'visibleJobs', 'moreMatches', 'saveToAppButton', 'goToApplication',
    'loadingJobs', 'loadMoreJobs', 'matchesLocation', 'applicationsHeading',
    'applicationsHistoryHeading', 'noAvailableJobs',
  ].map((key) => `dashboard.${key}`),
}

function lookup(dictionary, path) {
  return path.split('.').reduce((node, part) => node?.[part], dictionary)
}

function placeholders(value) {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',')
}

test('active onboarding, dashboard, employment, industry, and auth keys resolve in every locale', () => {
  const keys = [
    ...activeKeys.onboarding,
    ...activeKeys.dashboard,
    ...['full-time', 'part-time', 'contract', 'praktik', 'tillsvidare', 'visstid'].map((key) => `onboarding.employmentTypes.${key}`),
    ...['defense', 'tobacco', 'gambling', 'oilGas'].map((key) => `onboarding.industries.${key}`),
    ...['lager', 'vård', 'kontor', 'IT', 'bygg', 'restaurang', 'sälj', 'industri', 'transport'].map((key) => `onboarding.industryNames.${key}`),
    ...['signIn.title', 'signIn.subtitle', 'signIn.demoTitle', 'signIn.demoDesc', 'signIn.emailLabel', 'signIn.signingIn', 'signIn.signInDemo', 'signIn.signInLink', 'signIn.demoNote', 'signUp.title', 'signUp.subtitle', 'signUp.demoTitle', 'signUp.demoDesc', 'signUp.creating', 'signUp.createDemo', 'signUp.haveAccount'].map((key) => `auth.${key}`),
  ]
  for (const locale of localeCodes) {
    for (const key of keys) {
      assert.equal(typeof lookup(dictionaries[locale], key), 'string', `${locale} is missing ${key}`)
    }
  }
})

test('active translated strings preserve the source locale interpolation placeholders', () => {
  const keys = [...activeKeys.onboarding, ...activeKeys.dashboard]
  for (const locale of localeCodes.slice(1)) {
    for (const key of keys) {
      assert.equal(
        placeholders(lookup(dictionaries[locale], key)),
        placeholders(lookup(dictionaries.sv, key)),
        `${locale}.${key} must preserve interpolation tokens`,
      )
    }
  }
})

test('locale dictionaries contain no duplicate keys that could mask a translation', () => {
  for (const locale of localeCodes) {
    const source = readFileSync(`lib/i18n/locales/${locale}.js`, 'utf8')
    const ast = acorn.parse(source, { sourceType: 'module', ecmaVersion: 'latest', locations: true })
    const root = ast.body.find((node) => node.type === 'ExportDefaultDeclaration').declaration
    function check(node, path = []) {
      if (node.type !== 'ObjectExpression') return
      const seen = new Map()
      for (const property of node.properties) {
        if (property.type !== 'Property') continue
        const key = property.key.name ?? property.key.value
        assert.equal(seen.has(key), false, `${locale}.${[...path, key].join('.')} duplicated on lines ${seen.get(key)} and ${property.loc.start.line}`)
        seen.set(key, property.loc.start.line)
        check(property.value, [...path, key])
      }
    }
    check(root)
  }
})

test('sign-up exposes path-based Clerk routing and demo registration only as the unconfigured fallback', () => {
  const signup = readFileSync('app/sign-up/[[...sign-up]]/page.js', 'utf8')
  assert.match(signup, /const useClerk = isClerkConfigured\(\)/)
  assert.match(signup, /<ClerkSignUp[\s\S]*?path="\/sign-up"[\s\S]*?routing="path"[\s\S]*?signInUrl="\/sign-in"/)
  assert.match(signup, /setDemoSessionCookie\(demoUser\.id\)/)
  assert.match(signup, /router\.push\('\/onboarding'\)/)
  assert.match(signup, /auth\.signUp\.title/)
})
