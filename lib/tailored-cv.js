// lib/tailored-cv.js
//
// "Skräddarsytt CV per ansökan" — generation core.
//
// Swedish job coaches (Rusta och matcha) teach one core technique: never
// send the same CV twice, tailor it to the posting. This module produces
// that tailored CV from the user's OWN uploaded CV + profile, under hard
// honesty constraints:
//
//   • Every claim must be traceable to the user's real CV/profile.
//     `extractUnsupportedClaims()` + `parseTailoredCv()` DROP any
//     summary/bullet/skill carrying an employer, title, year, number or
//     skill that does not occur in the source. Fabrication is not
//     "discouraged in the prompt" — it is removed after generation.
//   • Allowed: reordering sections, emphasising relevant experience,
//     rephrasing bullets in the posting's vocabulary, rewriting the
//     professional summary.
//   • A requirement the candidate does not meet is NOT added to the CV;
//     it is reported neutrally in `unmetRequirements` for the preview.
//   • Personnummer / sensitive IDs are stripped from every generated
//     field (`stripSensitiveIds`), independent of the prompt.
//
// Two generators, one contract:
//   • `generateTailoredCvWithLlm()` — Groq (provider chain in lib/groq.js).
//   • `fallbackTailoredCv()` — deterministic, no network. Reorders and
//     selects the candidate's own sentences by relevance to the posting.
//     Used when no key is configured / the LLM returns prose / the
//     honesty gate rejects everything.
//
// `tailorCv()` is the single entry point the API route calls. It never
// throws on "no CV" — it returns `{ ok: false, reason: 'no_cv' }` so the
// UI can show the upload prompt instead of an error.

import { generateText } from './groq.js'
import {
  extractRequirements,
  buildProfileCorpus,
  isRequirementMet,
} from './hard-requirements.js'

export const SUMMARY_MAX_CHARS = 1200
export const ITEM_MAX_CHARS = 400
export const MAX_SECTIONS = 6
export const MAX_ITEMS_PER_SECTION = 8
export const MAX_SKILLS = 20
export const MAX_CHANGES = 8

// ---------------------------------------------------------------------------
// Sensitive-ID scrubbing
// ---------------------------------------------------------------------------

// Swedish personnummer: YYYYMMDD-XXXX, YYMMDD-XXXX and the + separator
// variant (100+ years old). Also matches an org.nr-shaped 10-digit run
// when it is separated exactly like a personnummer.
const PERSONNUMMER_PATTERNS = [
  /\b(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-+]?\d{4}\b/g,
  /\b\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-+]\d{4}\b/g,
]

/**
 * Remove personnummer-shaped strings. Returns the cleaned text (never
 * null) and never throws. Exported for the unit lock that asserts a
 * sensitive ID present in the source CV can never reach the generated
 * CV.
 */
export function stripSensitiveIds(text) {
  let out = String(text ?? '')
  for (const idPattern of PERSONNUMMER_PATTERNS) out = out.replace(idPattern, ' ')
  return out.replace(/[ \t]{2,}/g, ' ').trim()
}

export function containsSensitiveId(text) {
  const s = String(text ?? '')
  return PERSONNUMMER_PATTERNS.some((re) => {
    re.lastIndex = 0
    return re.test(s)
  })
}

// ---------------------------------------------------------------------------
// Honesty gate
// ---------------------------------------------------------------------------

// Words that legitimately start a sentence or a Swedish CV bullet and
// must not be read as a "proper noun claim".
const SENTENCE_WORDS = new Set([
  'jag', 'min', 'mitt', 'mina', 'vi', 'du', 'det', 'den', 'med', 'som', 'har',
  'är', 'och', 'på', 'för', 'till', 'under', 'efter', 'inom', 'genom', 'hos',
  'erfaren', 'kunnig', 'ansvarig', 'utvecklade', 'ledde', 'byggde',
  'implementerade', 'optimerade', 'samordnade', 'drev', 'coachade',
  'mentorerade', 'faciliterade', 'levererade', 'ökade', 'minskade',
  'arbetade', 'ansvarade', 'skötte', 'hanterade', 'skapade', 'designade',
  'studerade', 'utbildad', 'certifierad', 'senior', 'medior', 'junior',
  'frontend', 'backend', 'fullstack', 'kandidaten',
])

/**
 * Claims in `text` that do NOT occur in `corpus`.
 *
 * Claim kinds:
 *   • `number`  — digits (years, percentages, amounts, counts)
 *   • `proper`  — Capitalised multi-word sequence that is not a
 *                 sentence-initial word (employers, products, places,
 *                 certifications)
 *
 * Both are checked case-insensitively against the source corpus. The
 * check is intentionally conservative: a claim the source does not
 * contain is removed rather than shown to a recruiter.
 *
 * @param {string} text
 * @param {string} corpus lowercased source text
 * @returns {Array<{ claim: string, kind: 'number'|'proper' }>}
 */
export function extractUnsupportedClaims(text, corpus) {
  const haystack = String(corpus || '').toLowerCase()
  const source = String(text || '')
  if (!source.trim()) return []
  const unsupported = []
  const seen = new Set()

  const numbers = source.match(/\b\d+(?:[.,]\d+)?\b/g) || []
  for (const claim of numbers) {
    if (seen.has(claim)) continue
    seen.add(claim)
    if (!haystack.includes(claim.toLowerCase())) unsupported.push({ claim, kind: 'number' })
  }

  const proper = source.match(/\b[A-ZÅÄÖ][A-Za-zÅÄÖåäöéü]{2,}(?:\s+[A-ZÅÄÖ][A-Za-zÅÄÖåäöéü]{2,})*\b/g) || []
  for (const rawClaim of proper) {
    const claim = rawClaim.trim()
    const firstWord = claim.split(/\s+/)[0].toLowerCase()
    if (SENTENCE_WORDS.has(firstWord)) continue
    // Single-token claims must have an interior lowercase→uppercase
    // boundary or be 4+ chars, so ordinary sentence-starting nouns
    // ("Utbildning", "Erfarenhet") that slipped past the stoplist are
    // not treated as fabricated employers.
    if (!claim.includes(' ') && claim.length < 4) continue
    if (seen.has(claim)) continue
    seen.add(claim)
    if (!haystack.includes(claim.toLowerCase())) unsupported.push({ claim, kind: 'proper' })
  }

  return unsupported
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

/**
 * Build the tailoring prompt. The hard rules are stated with the same
 * absoluteness as the cover-letter prompt (lib/groq.js) because models
 * follow trailing absolute directives best. Exported so the unit suite
 * can lock the honesty clauses against accidental rewording.
 */
export function buildTailoredCvPrompt({ job = {}, profile = {} } = {}) {
  const cvText = String(profile.cvText || '').trim()
  const cvSummary = String(profile.cvSummary || '').trim()
  const skills = Array.isArray(profile.skills) ? profile.skills.join(', ') : ''
  const { hard, niceToHave } = extractRequirements(job.description)

  return [
    'Du skräddarsyr ett befintligt CV för EN specifik jobbannons. Du skriver på svenska.',
    '',
    'ABSOLUTA REGLER (bryt aldrig):',
    '1. Varje påstående måste gå att spåra till kandidatens riktiga CV eller profil nedan. Hitta ALDRIG på arbetsgivare, jobbtitlar, datum, utbildningar, certifieringar, kompetenser eller siffror.',
    '2. Du får ENDAST: ordna om avsnitt, lyfta fram relevant erfarenhet, formulera om punkter med annonsens vokabulär, samt skriva om den professionella sammanfattningen.',
    '3. Om annonsen kräver något kandidaten inte har: lägg INTE till det. Notera det neutralt i "unmetRequirements".',
    '4. Ta ALDRIG med personnummer eller andra känsliga identitetsuppgifter.',
    '5. Behåll kandidatens egna arbetsgivare, titlar och årtal exakt som de står i CV:t.',
    '',
    `JOBBANNONS`,
    `Titel: ${job.title || ''}`,
    `Företag: ${job.company || ''}`,
    `Ort: ${job.location || ''}`,
    hard.length ? `Krav:\n- ${hard.join('\n- ')}` : '',
    niceToHave.length ? `Meriterande:\n- ${niceToHave.join('\n- ')}` : '',
    job.description ? `Beskrivning:\n${String(job.description).slice(0, 4000)}` : '',
    '',
    'KANDIDATENS CV (enda tillåtna källan):',
    cvText ? cvText.slice(0, 6000) : '(ingen uppladdad CV-fil)',
    cvSummary ? `\nKandidatens egen sammanfattning:\n${cvSummary.slice(0, 1500)}` : '',
    skills ? `\nKandidatens registrerade kompetenser: ${skills}` : '',
    profile.education ? `\nUtbildning (profil): ${profile.education}` : '',
    '',
    'Returnera ENDAST giltig JSON (ingen markdown, ingen förklaring):',
    '{',
    '  "headline": "kort yrkesrubrik som står i CV:t",',
    '  "summary": "2-3 meningar, faktabaserad, speglar annonsens vokabulär",',
    '  "sections": [{ "title": "Erfarenhet", "items": ["..."] }],',
    '  "skills": ["endast kompetenser som finns i CV:t"],',
    '  "changes": [{ "code": "summary_rewritten" }],',
    '  "unmetRequirements": ["krav som kandidaten inte uppfyller"]',
    '}',
    '',
    'changes.code får endast vara: summary_rewritten, skills_emphasized, sections_reordered, requirements_noted.',
    'SKRÄDDARSYTT-CV',
  ]
    .filter((line) => line !== '')
    .join('\n')
}

// ---------------------------------------------------------------------------
// Parsing + honesty filtering
// ---------------------------------------------------------------------------

const ALLOWED_CHANGE_CODES = new Set([
  'summary_rewritten',
  'skills_emphasized',
  'sections_reordered',
  'requirements_noted',
])

function coerceJson(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  const attempts = []
  attempts.push(text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim())
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start !== -1 && end > start) attempts.push(text.slice(start, end + 1))
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object') return parsed
    } catch (_) {
      // try the next shape
    }
  }
  return null
}

/**
 * Parse + sanitise LLM output into the canonical tailored-CV shape.
 *
 * Returns `null` when the model produced no usable JSON — callers then
 * use `fallbackTailoredCv()`. Every surviving field has passed the
 * honesty gate; `droppedClaims` is the machine-readable record of what
 * the gate removed (surfaced in the preview as "Borttaget: …").
 */
export function parseTailoredCv(raw, { job = {}, profile = {} } = {}) {
  const data = coerceJson(raw)
  if (!data) return null
  const corpus = buildProfileCorpus(profile)
  const droppedClaims = []

  const cleanText = (value, max) =>
    stripSensitiveIds(String(value ?? '')).replace(/\s+/g, ' ').trim().slice(0, max)

  // ---- skills: must exist in the source ----
  const skills = []
  const seenSkills = new Set()
  for (const rawSkill of Array.isArray(data.skills) ? data.skills : []) {
    const skill = stripSensitiveIds(String(rawSkill ?? '')).trim()
    if (!skill || skill.length > 60) continue
    const key = skill.toLowerCase()
    if (seenSkills.has(key)) continue
    seenSkills.add(key)
    if (corpus.includes(key)) {
      skills.push(skill)
    } else {
      // The posting asked for it (or the model volunteered it) but the
      // candidate's own CV never mentions it — never ship it.
      droppedClaims.push({ claim: skill, kind: 'skill' })
    }
  }

  // ---- summary ----
  let summary = cleanText(data.summary, SUMMARY_MAX_CHARS)
  if (summary) {
    const unsupported = extractUnsupportedClaims(summary, corpus)
    if (unsupported.length > 0) {
      droppedClaims.push(...unsupported.map((c) => ({ ...c, context: 'summary' })))
      summary = ''
    }
  }

  // ---- sections / items ----
  const sections = []
  for (const rawSection of Array.isArray(data.sections) ? data.sections : []) {
    if (!rawSection || typeof rawSection !== 'object') continue
    const title = cleanText(rawSection.title, 60)
    const items = []
    for (const rawItem of Array.isArray(rawSection.items) ? rawSection.items : []) {
      const item = cleanText(rawItem, ITEM_MAX_CHARS)
      if (!item) continue
      const unsupported = extractUnsupportedClaims(item, corpus)
      if (unsupported.length > 0) {
        droppedClaims.push(
          ...unsupported.map((c) => ({ ...c, context: title || 'item' })),
        )
        continue
      }
      items.push(item)
      if (items.length >= MAX_ITEMS_PER_SECTION) break
    }
    if (items.length === 0) continue
    sections.push({ title: title || 'Erfarenhet', items })
    if (sections.length >= MAX_SECTIONS) break
  }

  // No surviving body content means the gate consumed the output; the
  // deterministic fallback should take over instead of shipping an
  // almost-empty CV.
  if (sections.length === 0) return null

  // ---- changes ----
  const changes = []
  for (const rawChange of Array.isArray(data.changes) ? data.changes : []) {
    const entry = typeof rawChange === 'string' ? { code: rawChange } : rawChange
    const code = String(entry?.code || '').trim()
    if (!ALLOWED_CHANGE_CODES.has(code)) continue
    const detail = entry?.detail ? cleanText(entry.detail, 120) : ''
    changes.push({ code, ...(detail ? { detail } : {}) })
    if (changes.length >= MAX_CHANGES) break
  }

  return {
    cv: {
      headline: cleanText(data.headline, 80),
      summary,
      sections,
      skills: skills.slice(0, MAX_SKILLS),
      changes,
      // The unmet list is recomputed from the AD server-side (see
      // tailorCv) — the model's own list is advisory only.
      unmetRequirements: [],
    },
    droppedClaims,
  }
}

// ---------------------------------------------------------------------------
// Deterministic fallback (no network)
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  'och', 'att', 'det', 'som', 'på', 'för', 'med', 'den', 'till', 'av', 'är',
  'en', 'ett', 'har', 'jag', 'vi', 'du', 'i', 'om', 'samt', 'eller', 'inom',
])

function tokenSet(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9åäöéü+#\s]/gi, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t)),
  )
}

/**
 * Deterministic tailoring: keep the candidate's own sentences, ordered
 * by relevance to the posting. This is exactly the allowed transform
 * (reordering + emphasis) with zero fabrication risk, so it is the
 * offline path and the post-gate fallback.
 */
export function fallbackTailoredCv({ job = {}, profile = {} } = {}) {
  const source = stripSensitiveIds(
    String(profile.cvText || profile.cvSummary || '').trim(),
  )
  const corpus = buildProfileCorpus(profile)
  const jobTokens = tokenSet(
    [job.title, job.company, job.description, ...(extractRequirements(job.description).hard || [])]
      .filter(Boolean)
      .join(' '),
  )

  const lines = source
    .split(/\n+|(?<=[.!?])\s+/u)
    .map((line) => line.replace(/^[•·*\-–—\s]+/, '').trim())
    .filter((line) => line.length >= 15)

  // Scored with a plain indexed loop (not an anonymous .map callback) so
  // the local bindings live in this named function’s scope — the
  // `lint:scope` scanner keys scopes by function name, and anonymous
  // callbacks share the `'<anon>'` bucket.
  const scored = []
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const sourceLine = lines[lineIndex]
    const lineTokens = tokenSet(sourceLine)
    let lineHits = 0
    for (const word of lineTokens) if (jobTokens.has(word)) lineHits += 1
    scored.push({ line: sourceLine, index: lineIndex, hits: lineHits })
  }
  // Stable relevance sort: score first, original order as tie-break.
  const ordered = scored
    .slice()
    .sort((a, b) => (b.hits - a.hits) || (a.index - b.index))

  const items = []
  const seen = new Set()
  for (const entry of ordered) {
    const key = entry.line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    items.push(entry.line.slice(0, ITEM_MAX_CHARS))
    if (items.length >= MAX_ITEMS_PER_SECTION) break
  }

  const skills = []
  const seenSkills = new Set()
  for (const rawSkill of Array.isArray(profile.skills) ? profile.skills : []) {
    const skill = String(rawSkill || '').trim()
    const key = skill.toLowerCase()
    if (!skill || seenSkills.has(key)) continue
    if (!corpus.includes(key)) continue
    seenSkills.add(key)
    skills.push(skill)
    if (skills.length >= MAX_SKILLS) break
  }
  // A profile without structured skills still gets the posting-relevant
  // tokens that literally occur in the CV (e.g. "React" in a bullet).
  if (skills.length === 0) {
    for (const token of jobTokens) {
      if (token.length < 4) continue
      if (!corpus.includes(token)) continue
      skills.push(token.charAt(0).toUpperCase() + token.slice(1))
      if (skills.length >= 8) break
    }
  }

  const changes = []
  if (items.length > 0) changes.push({ code: 'sections_reordered' })
  if (skills.length > 0) changes.push({ code: 'skills_emphasized', detail: skills.slice(0, 5).join(', ') })

  return {
    cv: {
      headline: String(profile.currentJobTitle || (profile.jobTitles || [])[0] || '').slice(0, 80),
      summary: stripSensitiveIds(String(profile.cvSummary || '').trim()).slice(0, SUMMARY_MAX_CHARS),
      sections: items.length > 0 ? [{ title: 'Erfarenhet', items }] : [],
      skills,
      changes,
      unmetRequirements: [],
    },
    droppedClaims: [],
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Produce a tailored CV for one job. Never throws.
 *
 * @returns {Promise<{ ok: true, cv, source, droppedClaims } | { ok: false, reason: 'no_cv' }>}
 */
export async function tailorCv({ profile = {}, job = {} } = {}) {
  const hasCv = Boolean(String(profile.cvText || '').trim() || String(profile.cvSummary || '').trim())
  if (!hasCv) return { ok: false, reason: 'no_cv' }

  let result = null
  let source = 'rules'
  try {
    const raw = await generateText(buildTailoredCvPrompt({ job, profile }), {
      maxTokens: 900,
      temperature: 0.2,
    })
    const parsed = parseTailoredCv(raw, { job, profile })
    if (parsed) {
      result = parsed
      source = 'ai'
    }
  } catch (err) {
    console.warn('[tailored-cv] LLM tailoring failed, using rules:', err?.message || err)
  }
  if (!result) result = fallbackTailoredCv({ job, profile })

  // Unmet hard requirements are computed from the AD, not trusted from
  // the model: the preview's "Krav du inte uppfyller" list must be
  // accurate even when the LLM omits it.
  const corpus = buildProfileCorpus(profile)
  const { hard } = extractRequirements(job.description)
  // Same matcher the dashboard notice uses, so "Krav du inte uppfyller"
  // and the popup can never disagree about which requirements are met.
  const unmetRequirements = hard
    .filter((req) => !isRequirementMet(req, corpus).met)
    .slice(0, 8)

  const cv = { ...result.cv, unmetRequirements }
  if (unmetRequirements.length > 0 && !cv.changes.some((c) => c.code === 'requirements_noted')) {
    cv.changes.push({ code: 'requirements_noted' })
  }

  // Final belt-and-braces scrub: nothing personnummer-shaped leaves this
  // function, whatever the generator did.
  cv.summary = stripSensitiveIds(cv.summary)
  cv.headline = stripSensitiveIds(cv.headline)
  cv.sections = cv.sections.map((s) => ({
    title: stripSensitiveIds(s.title),
    items: s.items.map(stripSensitiveIds).filter(Boolean),
  }))

  return { ok: true, cv, source, droppedClaims: result.droppedClaims || [] }
}
