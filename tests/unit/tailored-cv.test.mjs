// tests/unit/tailored-cv.test.mjs
//
// Honesty gates for "Skräddarsytt CV per ansökan".
//
// The product contract is absolute: every claim in the tailored CV must
// be traceable to the candidate's own CV/profile. The test at the
// centre of this file is the spec's own example —
//
//   "posting demands a skill the user lacks → it must NOT appear in the
//    generated CV"
//
// — plus the personnummer rule ("must NEVER appear in generated CVs")
// and the no-CV path (skip + friendly prompt, never an error).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTailoredCvPrompt,
  parseTailoredCv,
  fallbackTailoredCv,
  tailorCv,
  stripSensitiveIds,
  containsSensitiveId,
  extractUnsupportedClaims,
} from '../../lib/tailored-cv.js'

const PROFILE = {
  fullName: 'Demo Användare',
  cvText:
    'Frontend Developer med 5 års erfarenhet av React, TypeScript, Next.js och Node.js. ' +
    'Tidigare roller på Spotify och Klarna. CI/CD med Docker och AWS.',
  cvSummary: 'Frontend-utvecklare i Stockholm med fokus på React och TypeScript.',
  jobTitles: ['Frontend Developer'],
  skills: ['React', 'TypeScript', 'Next.js'],
  education: 'Civilingenjör Datateknik',
  currentJobTitle: 'Frontend Developer',
}

const JOB = {
  id: 'af-1',
  title: 'Senior Frontend Developer',
  company: 'Acme AB',
  description: [
    'Krav:',
    '- Erfarenhet av React och TypeScript',
    '- Erfarenhet av Kubernetes',
  ].join('\n'),
}

test('buildTailoredCvPrompt: states the honesty rules absolutely', () => {
  const prompt = buildTailoredCvPrompt({ job: JOB, profile: PROFILE })
  assert.match(prompt, /ABSOLUTA REGLER/)
  assert.match(prompt, /Hitta ALDRIG på arbetsgivare, jobbtitlar, datum/)
  assert.match(prompt, /personnummer/)
  assert.match(prompt, /Krav du inte uppfyller|lägg INTE till det/)
  // The ad travels with the prompt so the model can mirror vocabulary.
  assert.match(prompt, /Senior Frontend Developer/)
  assert.match(prompt, /SKRÄDDARSYTT-CV/)
})

test('parseTailoredCv: posting demands Kubernetes, the CV lacks it → it must NOT appear', () => {
  // What a careless model returns: the missing skill added, plus an
  // invented employer (Tesla) in a bullet.
  const llmOutput = JSON.stringify({
    headline: 'Frontend Developer',
    summary: 'Frontend-utvecklare med erfarenhet av React, TypeScript och Kubernetes.',
    sections: [
      {
        title: 'Erfarenhet',
        items: [
          'Frontend-utvecklare på Spotify med React och TypeScript.',
          'Utvecklade gränssnitt på Tesla med Kubernetes.',
        ],
      },
    ],
    skills: ['React', 'TypeScript', 'Kubernetes'],
    changes: [{ code: 'summary_rewritten' }],
  })

  const parsed = parseTailoredCv(llmOutput, { job: JOB, profile: PROFILE })
  assert.ok(parsed, 'the section with traceable content must survive')
  const serialised = JSON.stringify(parsed.cv)

  // THE contract: neither the demanded-but-missing skill nor the
  // invented employer reaches the CV.
  assert.ok(!/kubernetes/i.test(serialised), 'Kubernetes must not appear — it is not in the CV')
  assert.ok(!/tesla/i.test(serialised), 'Tesla must not appear — it is not in the CV')
  // Traceable content is kept.
  assert.ok(/spotify/i.test(serialised), 'a real employer from the CV is kept')
  assert.deepEqual(parsed.cv.skills, ['React', 'TypeScript'])
  // The removal is recorded (machine-readable summary of what changed).
  const dropped = parsed.droppedClaims.map((c) => c.claim.toLowerCase())
  assert.ok(dropped.includes('kubernetes'))
  assert.ok(dropped.some((c) => c.includes('tesla')))
})

test('parseTailoredCv: unsupported summary falls back to empty instead of shipping the claim', () => {
  const llmOutput = JSON.stringify({
    summary: 'Jag har arbetat 7 år på Google med Kubernetes.',
    sections: [{ title: 'Erfarenhet', items: ['Frontend-utvecklare på Spotify.'] }],
    skills: [],
  })
  const parsed = parseTailoredCv(llmOutput, { job: JOB, profile: PROFILE })
  assert.ok(parsed)
  assert.equal(parsed.cv.summary, '')
  assert.ok(!/google/i.test(JSON.stringify(parsed.cv)))
})

test('parseTailoredCv: returns null when nothing survives the honesty gate', () => {
  const llmOutput = JSON.stringify({
    sections: [{ title: 'Erfarenhet', items: ['Senior på Tesla med Kubernetes.'] }],
  })
  assert.equal(parseTailoredCv(llmOutput, { job: JOB, profile: PROFILE }), null)
})

test('parseTailoredCv: prose / markdown output is rejected, not half-parsed', () => {
  assert.equal(parseTailoredCv('Här är ditt CV: React, TypeScript!', { job: JOB, profile: PROFILE }), null)
})

test('personnummer is stripped from generated content', () => {
  assert.equal(containsSensitiveId('850101-1234'), true)
  assert.equal(containsSensitiveId('198501011234'), true)
  const cleaned = stripSensitiveIds('Kontakt: 850101-1234, Stockholm')
  assert.equal(containsSensitiveId(cleaned), false)
  assert.ok(!cleaned.includes('850101'))

  const parsed = parseTailoredCv(
    JSON.stringify({
      summary: 'Frontend-utvecklare, personnummer 850101-1234.',
      sections: [{ title: 'Erfarenhet', items: ['Frontend-utvecklare på Spotify.'] }],
      skills: ['React'],
    }),
    { job: JOB, profile: PROFILE },
  )
  // Either the summary is dropped by the gate or the ID is scrubbed —
  // in no case may a personnummer reach the CV.
  assert.ok(parsed)
  assert.equal(containsSensitiveId(JSON.stringify(parsed.cv)), false)
})

test('extractUnsupportedClaims: numbers and employers absent from the source are flagged', () => {
  const corpus = 'spotify klarna react typescript 5 års erfarenhet'
  const claims = extractUnsupportedClaims('Ökade försäljningen 40% på Tesla 2019.', corpus)
  const found = claims.map((c) => c.claim)
  assert.ok(found.includes('40'))
  assert.ok(found.includes('Tesla'))
  assert.ok(found.includes('2019'))
  // A sentence-initial ordinary word is not a claim.
  const benign = extractUnsupportedClaims('Utvecklade gränssnitt i React.', corpus)
  assert.equal(benign.length, 0)
})

test('fallbackTailoredCv: only the candidate’s own material, reordered', () => {
  const { cv } = fallbackTailoredCv({ job: JOB, profile: PROFILE })
  assert.ok(cv.sections.length > 0)
  const allItems = cv.sections.flatMap((s) => s.items).join(' ')
  assert.match(allItems, /React|Spotify|TypeScript/)
  assert.ok(!/kubernetes/i.test(JSON.stringify(cv)))
  assert.ok(!/tesla/i.test(JSON.stringify(cv)))
})

test('tailorCv: no uploaded CV → skip with reason no_cv (never an error)', async () => {
  const result = await tailorCv({ profile: { fullName: 'Utan CV' }, job: JOB })
  assert.deepEqual(result, { ok: false, reason: 'no_cv' })
})

test('tailorCv: runs end-to-end on the CV and records unmet hard requirements', async () => {
  // No LLM key in the unit environment → lib/groq.js returns '' and the
  // deterministic fallback runs. The contract holds either way.
  const result = await tailorCv({ profile: PROFILE, job: JOB })
  assert.equal(result.ok, true)
  assert.ok(result.cv.sections.length > 0)
  assert.ok(['ai', 'rules'].includes(result.source))
  // Kubernetes is a hard requirement the CV does not meet: noted, NOT
  // added to the CV content.
  assert.ok(result.cv.unmetRequirements.some((r) => /kubernetes/i.test(r)))
  assert.ok(!/kubernetes/i.test(result.cv.summary || ''))
  assert.equal(containsSensitiveId(JSON.stringify(result.cv)), false)
})
