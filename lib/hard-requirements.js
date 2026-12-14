// lib/hard-requirements.js
//
// "Krav" vs "meriterande" for a job ad, plus the matching pass that
// decides whether the candidate's CV/profile covers ANY of the hard
// requirements. Pure JS (no network, no Mongo) so the detection rules
// are unit-testable and the dashboard can run them client-side.
//
// Why this exists: Swedish job coaches teach candidates to read the
// "Krav" heading as pass/fail and "Meriterande" as a bonus. The
// dashboard's non-blocking popup may only warn about a job when the ad
// lists at least one HARD requirement and the candidate covers NONE of
// them. Warning about a "meriterande" gap would be noise, and warning
// about a job with no requirements at all would be wrong.
//
// Parsing strategy (deterministic, no LLM):
//   1. Walk the ad line by line, tracking the current section from
//      headings ("Krav", "Kvalifikationer", "Vi söker", "Du har" →
//      hard; "Meriterande", "Önskvärt", "Bonus", "Plus", "Nice to
//      have" → nice-to-have).
//   2. Classify bullet/short lines by the active section. Lines before
//      any heading are only hard requirements when they literally
//      start with "Krav" / "Du måste" (the ad states it inline).
//   3. Leave prose paragraphs under no heading alone — most ATS ads
//      mix duties into the description and extracting them as
//      requirements produces false "you don't qualify" warnings.
//
// Matching strategy: a requirement is "met" when at least half of its
// key tokens appear anywhere in the candidate's corpus (CV text, manual
// summary, skills, job titles, education, current role). Key tokens are
// the requirement's words minus Swedish function words and generic
// recruitment vocabulary ("erfarenhet", "kunskap", "förmåga", …), so
// "Minst 3 års erfarenhet av React" is judged on "react" rather than
// passing because every ad says "erfarenhet".

// Headings that introduce HARD requirements.
const HARD_HEADINGS = /^(?:krav|kravprofil|kvalifikationer|vi söker|vi soker|du har|du behöver|du är|du ar|must have|requirements|required|qualifications|what you(?:'|’)?ll need)\b/i

// Headings that introduce MERITERANDE (nice-to-have) requirements.
const NICE_HEADINGS = /^(?:meriterande|meriterar|önskvärt|onskvart|önskvärt|önskemål|bra att ha|bonus|plus|extra|nice to have|preferred|preferred qualifications|desirable)\b/i

// Inline hard-requirement markers (used when no heading precedes the
// line).
const INLINE_HARD = /^(?:krav\s*[:•-]|du måste|du maste|obligatoriskt|required\s*[:•-])/i

// Generic recruitment words that must not by themselves "match" a
// requirement. Keeping these out is what makes a React developer fail a
// warehouse ad's "erfarenhet av truckkörning" requirement.
const GENERIC_TOKENS = new Set([
  'erfarenhet', 'erfarenheter', 'erfaren', 'kunskap', 'kunskaper', 'förmåga', 'formaga',
  'god', 'goda', 'bra', 'stor', 'stora', 'minst', 'års', 'ars', 'år', 'ar',
  'arbete', 'arbeta', 'arbetsuppgifter', 'rollen', 'roll', 'tjänsten', 'tjansten',
  'samt', 'eller', 'med', 'och', 'att', 'du', 'vi', 'har', 'kan', 'ska', 'inom',
  'för', 'for', 'på', 'pa', 'av', 'till', 'som', 'det', 'den', 'en', 'ett',
  'mer', 'mycket', 'samt', 'även', 'aven', 'så', 'sa', 'hos', 'vår', 'var',
  'våra', 'vara', 'dig', 'din', 'dina', 'ditt', 'jobb', 'jobbet', 'tjänst',
  'erfarenhet av', 'krav', 'meriterande', 'söker', 'soker', 'behärskar',
  'beharskar', 'flytande', 'svenska', 'engelska', 'språk', 'sprak',
  'experience', 'knowledge', 'skills', 'ability', 'years', 'with', 'and',
  'the', 'you', 'must', 'have', 'required', 'preferred', 'good',
])

function cleanLine(line) {
  return String(line || '')
    .replace(/\r/g, '')
    .replace(/^[\s>•·*\-–—]+/, '')
    .trim()
}

/**
 * Split a job description into hard requirements and nice-to-have
 * requirements. Never throws; an empty description yields two empty
 * arrays.
 *
 * @param {string} description
 * @returns {{ hard: string[], niceToHave: string[] }}
 */
export function extractRequirements(description) {
  const hard = []
  const niceToHave = []
  if (!description || typeof description !== 'string') return { hard, niceToHave }

  let mode = null // 'hard' | 'nice' | null
  for (const rawLine of description.split('\n')) {
    const line = cleanLine(rawLine)
    if (!line) continue
    // Heading detection runs on the raw (bullets stripped) line and
    // only for short lines — a 300-char paragraph that happens to
    // start with "Krav" is prose, not a section header.
    const isShort = line.length <= 60
    const hardHeading = HARD_HEADINGS.exec(line)
    if (isShort && hardHeading) {
      // "Krav: körkort B" — heading AND the first requirement on one
      // line. Only a real header qualifies: the line ends with ':' or
      // the text after the heading is a short phrase (≤3 words).
      // "Vi söker en frontendutvecklare till vårt team i Stockholm" is
      // an intro SENTENCE, not a section, and must not seed the hard
      // list with the rest of that sentence.
      const rest = line.slice(hardHeading[0].length).replace(/^[:\s-]+/, '').trim()
      const isHeader = /:$/.test(line) || (rest ? rest.split(/\s+/).length <= 3 : true)
      if (isHeader) {
        mode = 'hard'
        if (rest) hard.push(rest)
        continue
      }
    }
    if (isShort && NICE_HEADINGS.test(line)) { mode = 'nice'; continue }

    // Bullet-style requirement lines. A bullet under a heading is
    // always a requirement; a plain line only counts when it reads like
    // requirement phrasing rather than section prose ("Vi erbjuder
    // flextid…" under a Krav heading is company copy, not a krav).
    const isBullet = /^[\s>•·*\-–—]/.test(rawLine)
    const isProse = /^(vi|om|hos|som|det|den|vår|våra|här|idag|arbetsplatsen|företaget|tjänsten|rollen)\b/i.test(line)
    const looksLikeItem = isBullet || (!isProse && line.length <= 160)
    if (!looksLikeItem) continue

    if (mode === 'hard') {
      if (INLINE_HARD.test(line)) {
        hard.push(line.replace(INLINE_HARD, '').trim())
      } else if (isBullet || !isProse) {
        hard.push(line)
      }
    } else if (mode === 'nice') {
      if (isBullet || !isProse) niceToHave.push(line)
    } else if (INLINE_HARD.test(line)) {
      hard.push(line.replace(INLINE_HARD, '').trim())
    }
  }

  // De-duplicate (case-insensitive) while preserving order.
  const dedupe = (list) => {
    const seen = new Set()
    return list.filter((item) => {
      const key = item.toLowerCase().trim()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  return {
    hard: dedupe(hard).slice(0, 20),
    niceToHave: dedupe(niceToHave).slice(0, 20),
  }
}

/**
 * Informative tokens for a requirement: lowercase alphanumeric words of
 * 3+ chars minus the generic recruitment vocabulary. Used both for the
 * match test and as the unit-test surface.
 */
export function requirementKeyTokens(requirement) {
  return String(requirement || '')
    .toLowerCase()
    .replace(/[^a-z0-9åäöéü\s+#.-]/gi, ' ')
    .split(/[\s/.]+/)
    .map((t) => t.replace(/^[-+#]+|[-+#]+$/g, ''))
    .filter((t) => t.length >= 3 && !GENERIC_TOKENS.has(t))
}

/**
 * Is one requirement covered by the candidate corpus?
 *
 * @param {string} requirement
 * @param {string} corpus lowercased source text (see buildProfileCorpus)
 * @returns {{ met: boolean, tokens: string[], matched: string[] }}
 */
export function isRequirementMet(requirement, corpus) {
  const tokens = requirementKeyTokens(requirement)
  if (tokens.length === 0) return { met: false, tokens, matched: [] }
  const haystack = String(corpus || '').toLowerCase()
  const matched = tokens.filter((t) => haystack.includes(t))
  return { met: matched.length / tokens.length >= 0.5, tokens, matched }
}

/**
 * Build the lowercased corpus used by the matcher from a stored profile.
 * `cvText` (parsed upload) and `cvSummary` are the primary sources;
 * structured fields are appended so a profile with no upload still
 * matches on its declared skills/titles.
 */
export function buildProfileCorpus(profile) {
  if (!profile) return ''
  const parts = [
    profile.cvText,
    profile.cvSummary,
    Array.isArray(profile.jobTitles) ? profile.jobTitles.join(' ') : profile.jobTitles,
    Array.isArray(profile.skills) ? profile.skills.join(' ') : profile.skills,
    profile.currentJobTitle,
    profile.currentOrganization,
    profile.education,
    Array.isArray(profile.industries) ? profile.industries.join(' ') : profile.industries,
  ]
  return parts.filter(Boolean).map((p) => String(p)).join('\n').toLowerCase()
}

/**
 * The dashboard/API entry point: does this job warn the candidate?
 *
 * Returns `null` when no popup should be shown, or a structured warning
 * object. Rules (from the product spec):
 *   • no hard requirements listed → null
 *   • candidate has no CV/profile evidence → null (the SAVED-CV upload
 *     prompt owns that state; a "you don't qualify" popup on an empty
 *     profile would be wrong)
 *   • at least one hard requirement met → null
 *   • ≥1 hard requirement and NONE met → warning
 *
 * @returns {null | { hardRequirements: string[], unmet: string[], niceToHave: string[] }}
 */
export function evaluateRequirementMatch({ job, profile } = {}) {
  const description = job?.description || job?.summary || ''
  const { hard, niceToHave } = extractRequirements(description)
  if (hard.length === 0) return null
  const corpus = buildProfileCorpus(profile)
  if (!corpus.trim()) return null
  const results = hard.map((req) => ({ req, ...isRequirementMet(req, corpus) }))
  const met = results.filter((r) => r.met)
  if (met.length > 0) return null
  return {
    hardRequirements: hard,
    unmet: results.map((r) => r.req),
    niceToHave,
  }
}
