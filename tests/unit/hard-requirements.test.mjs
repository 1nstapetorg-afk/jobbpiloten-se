// tests/unit/hard-requirements.test.mjs
//
// Locks the "Krav" vs "meriterande" split and the zero-match detection
// that gates the non-blocking "requirements not met" notice.
//
// The product rule (Part 4 of the tailored-CV spec):
//   • the notice ONLY considers hard requirements ("krav")
//   • it fires when the ad lists ≥1 hard requirement and the CV/profile
//     matches NONE of them
//   • no requirements listed → no notice
//   • no CV/profile evidence → no notice (the upload prompt owns that
//     state)
//   • a "meriterande" gap never triggers it

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractRequirements,
  requirementKeyTokens,
  isRequirementMet,
  buildProfileCorpus,
  evaluateRequirementMatch,
} from '../../lib/hard-requirements.js'

const FRONTEND_PROFILE = {
  cvText:
    'Frontend Developer med 5 års erfarenhet av React, TypeScript, Next.js och Node.js. ' +
    'CI/CD med Docker och AWS. Tidigare roller på Spotify och Klarna.',
  jobTitles: ['Frontend Developer'],
  skills: ['React', 'TypeScript', 'Next.js'],
}

const JOB_WITH_SECTIONS = {
  title: 'Frontendutvecklare',
  company: 'Acme AB',
  description: [
    'Vi söker en frontendutvecklare till vårt team i Stockholm.',
    '',
    'Krav:',
    '- 3 års erfarenhet av React',
    '- Erfarenhet av TypeScript',
    '',
    'Meriterande:',
    '- Kubernetes',
    '- Erfarenhet av AWS',
  ].join('\n'),
}

test('extractRequirements: splits Krav from Meriterande', () => {
  const { hard, niceToHave } = extractRequirements(JOB_WITH_SECTIONS.description)
  assert.equal(hard.length, 2)
  assert.match(hard[0], /React/)
  assert.match(hard[1], /TypeScript/)
  assert.equal(niceToHave.length, 2)
  assert.match(niceToHave[0], /Kubernetes/)
  // A hard requirement must never leak into the nice-to-have list and
  // vice versa — the notice depends on the split being exact.
  assert.ok(!hard.some((r) => /kubernetes/i.test(r)))
  assert.ok(!niceToHave.some((r) => /react/i.test(r)))
})

test('extractRequirements: inline "Krav:" lines without a heading still count', () => {
  const { hard, niceToHave } = extractRequirements(
    'Krav: körkort B\nVi erbjuder flextid och friskvård.',
  )
  assert.deepEqual(hard, ['körkort B'])
  assert.deepEqual(niceToHave, [])
})

test('extractRequirements: empty / missing description yields no requirements', () => {
  assert.deepEqual(extractRequirements(''), { hard: [], niceToHave: [] })
  assert.deepEqual(extractRequirements(undefined), { hard: [], niceToHave: [] })
  assert.deepEqual(extractRequirements('En helt vanlig annons utan kravlista.'), {
    hard: [],
    niceToHave: [],
  })
})

test('requirementKeyTokens: generic recruitment words do not count as signal', () => {
  const tokens = requirementKeyTokens('Minst 3 års erfarenhet av React')
  assert.deepEqual(tokens, ['react'])
})

test('isRequirementMet: a React requirement is met by a React CV', () => {
  const corpus = buildProfileCorpus(FRONTEND_PROFILE)
  assert.equal(isRequirementMet('Erfarenhet av React', corpus).met, true)
  assert.equal(isRequirementMet('Erfarenhet av truckkörning', corpus).met, false)
})

test('evaluateRequirementMatch: hard requirements + zero matches → warning', () => {
  const job = {
    title: 'Lagerarbetare',
    description: ['Krav:', '- Truckkörkort', '- Erfarenhet av lagerarbete'].join('\n'),
  }
  const warning = evaluateRequirementMatch({ job, profile: FRONTEND_PROFILE })
  assert.ok(warning, 'a job with hard requirements and zero matches must warn')
  assert.equal(warning.hardRequirements.length, 2)
  assert.equal(warning.unmet.length, 2)
})

test('evaluateRequirementMatch: one matched hard requirement is enough → no warning', () => {
  // Frontend CV: React matches, Kubernetes does not. One match means the
  // candidate is not "matching none", so the notice stays closed.
  const warning = evaluateRequirementMatch({ job: JOB_WITH_SECTIONS, profile: FRONTEND_PROFILE })
  assert.equal(warning, null)
})

test('evaluateRequirementMatch: meriterande-only ads never warn', () => {
  const job = {
    title: 'Frontendutvecklare',
    description: ['Meriterande:', '- Kubernetes', '- Erfarenhet av Go'].join('\n'),
  }
  assert.equal(evaluateRequirementMatch({ job, profile: FRONTEND_PROFILE }), null)
})

test('evaluateRequirementMatch: no requirements listed → no warning', () => {
  const job = { title: 'Frontendutvecklare', description: 'Kom och jobba med oss!' }
  assert.equal(evaluateRequirementMatch({ job, profile: FRONTEND_PROFILE }), null)
  assert.equal(evaluateRequirementMatch({ job: null, profile: FRONTEND_PROFILE }), null)
})

test('evaluateRequirementMatch: no CV/profile evidence → no warning (upload prompt wins)', () => {
  const job = {
    title: 'Lagerarbetare',
    description: ['Krav:', '- Truckkörkort'].join('\n'),
  }
  assert.equal(evaluateRequirementMatch({ job, profile: {} }), null)
  assert.equal(evaluateRequirementMatch({ job, profile: null }), null)
})
