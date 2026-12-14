// app/api/cv-pdf/route.js
//
// Part 5 — CV Enhancement. Fallback download for an optimized
// CV as a one-page PDF. Reuses pdf-lib (same dep as the
// Aktivitetsrapport) so we don't add a new package.
//
// The PDF is intentionally minimal: a single A4 page with the
// user's cvSummary (rewritten or raw) and a header with the
// profile.fullName. Not a full CV layout — that's a v0.4
// stretch. The endpoint exists so a user who can't install the
// browser extension can still download a clean, one-page
// printable version of their saved CV.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
// The CV layout lives in lib/cv-pdf.js so the tailored-CV pipeline
// renders the EXACT same template instead of a look-alike.
import { renderCvPdf } from '@/lib/cv-pdf'
import { trackEvent } from '@/lib/analytics'
import { requireCompleteProfile } from '@/lib/profile-check'
import { sanitiseForWinAnsi } from '@/lib/sanitise-winansi'
import { getDb } from '@/lib/mongo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// ---- Mongo singleton — shared self-healing helper (lib/mongo.js) ----

export async function GET(request) {
  try {
    const { userId, error } = await requireAuth(request)
    if (error) return error
    const db = await getDb()
    // Bug 1 fix (2026-07-20): route the lookup through the shared
    // helper so the canonical 404 message ("Profil hittades inte —
    // slutför /onboarding först.") is shared with email-preview /
    // extension/token / extension/email-body / extension/answer /
    // extension/ai-answers / email-draft / ai-usage.
    // cv-pdf historically returned `{ ok: false, error: '...' }` so
    // legacy callers branch on `resp.ok` — unwrap the helper's
    // NextResponse and rewrap so the JSON shape stays identical.
    const lookup = await requireCompleteProfile(db, userId)
    if (!lookup.ok) {
      const canonical = lookup.error ? await lookup.error.clone().json() : { error: 'Profil hittades inte' }
      return NextResponse.json({ ok: false, error: canonical.error }, { status: 404 })
    }
    const profile = lookup.profile
    // WinAnsi sanitising: pdf-lib's standard fonts throw
    // "WinAnsi cannot encode …" on the first codepoint outside CP1252,
    // which a real CV hits constantly ("•" bullets, ✓, arrows, emoji).
    // Un-sanitised, every such profile got a 500 instead of a PDF.
    const name = sanitiseForWinAnsi(profile.fullName || 'Kandidaten') || 'Kandidaten'
    const email = sanitiseForWinAnsi(profile.email || '')
    const phone = sanitiseForWinAnsi(profile.phone || '')
    const city = sanitiseForWinAnsi(String(profile.address || '').split(',').slice(-1)[0]?.trim() || '')
    // Prefer cvText (the parsed file body) — falls back to cvSummary.
    const summary = sanitiseForWinAnsi(profile.cvText || profile.cvSummary || '').trim()
    if (!summary) {
      return NextResponse.json(
        { ok: false, error: 'Inget CV eller sammanfattning att ladda ner.' },
        { status: 400 },
      )
    }
    // Shared template (lib/cv-pdf.js): header, contact line, divider,
    // body, footer. The plain download renders the saved CV as one
    // untitled paragraph, exactly as before the extraction.
    const pdfBytes = await renderCvPdf({
      profile: { fullName: name, email, phone, address: city },
      sections: [{ title: '', paragraphs: [summary] }],
    })
    trackEvent('cv_pdf_downloaded', { summaryLength: summary.length })
    return new Response(pdfBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="jobbpiloten-cv-${new Date().toISOString().slice(0, 10)}.pdf"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    console.error('[cv-pdf] error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: 'Kunde inte generera CV-PDF.' },
      { status: 500 },
    )
  }
}
