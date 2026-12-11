// lib/cv-pdf.js
//
// Single CV PDF template. Extracted from app/api/cv-pdf/route.js so the
// "Skräddarsytt CV" pipeline renders with the EXACT same visual
// template (header name, contact line, divider, body, footer) instead
// of a look-alike. Both callers now share one layout definition —
// change the template here and both downloads move together.
//
// The renderer is deliberately minimal (pdf-lib standard fonts, one A4
// page) because that is what /api/cv-pdf has always shipped: no
// embedded fonts, no images, no second page. `renderCvPdf` accepts
// titled sections so a tailored CV can carry "Profil / Erfarenhet /
// Kompetenser" blocks while the plain download still passes a single
// untitled paragraph.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { sanitiseForWinAnsi } from './sanitise-winansi.js'

// A4 in points.
const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 50
const LINE_HEIGHT = 14
const BODY_SIZE = 11
const SECTION_GAP = 10

function wrapText(text, font, size, maxWidth) {
  // pdf-lib has no built-in word wrap. Split on whitespace and measure
  // each candidate line with the embedded font so Swedish characters
  // and long URLs still fit the margin.
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const lines = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines
}

/**
 * Render a CV PDF.
 *
 * @param {object} opts
 * @param {object} opts.profile  stored profile (fullName/email/phone/address)
 * @param {Array}  opts.sections `[{ title?: string, paragraphs: string[] }]`
 *   — rendered in order. An empty/absent title renders the paragraphs
 *   as body text (the legacy /api/cv-pdf single-summary layout).
 * @param {string} [opts.footer] footer line (defaults to the brand line)
 * @returns {Promise<Uint8Array>} PDF bytes
 */
export async function renderCvPdf({ profile = {}, sections = [], footer = 'Genererad av JobbPiloten' } = {}) {
  const name = sanitiseForWinAnsi(profile.fullName || 'Kandidaten') || 'Kandidaten'
  const email = sanitiseForWinAnsi(profile.email || '')
  const phone = sanitiseForWinAnsi(profile.phone || '')
  const city = sanitiseForWinAnsi(
    String(profile.address || '').split(',').slice(-1)[0]?.trim() || '',
  )

  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  const maxWidth = PAGE_WIDTH - MARGIN * 2

  // ---- Header: name + contact ----
  let y = 800
  page.drawText(name, {
    x: MARGIN, y, size: 22, font: fontBold, color: rgb(0.1, 0.1, 0.15),
  })
  y -= 26
  const contact = [email, phone, city].filter(Boolean).join('  ·  ')
  if (contact) {
    page.drawText(contact, {
      x: MARGIN, y, size: 10, font, color: rgb(0.35, 0.35, 0.4),
    })
    y -= 18
  }
  page.drawLine({
    start: { x: MARGIN, y: y + 4 },
    end: { x: PAGE_WIDTH - MARGIN, y: y + 4 },
    thickness: 0.5,
    color: rgb(0.7, 0.7, 0.75),
  })
  y -= 14

  // ---- Body ----
  for (const section of sections) {
    if (!section) continue
    const title = sanitiseForWinAnsi(section.title || '').trim()
    if (title) {
      if (y < MARGIN + LINE_HEIGHT * 2) break
      page.drawText(title, {
        x: MARGIN, y, size: 12, font: fontBold, color: rgb(0.15, 0.15, 0.25),
      })
      y -= LINE_HEIGHT + 2
    }
    for (const paragraph of section.paragraphs || []) {
      const lines = wrapText(sanitiseForWinAnsi(paragraph || ''), font, BODY_SIZE, maxWidth)
      for (const line of lines) {
        if (y < MARGIN + LINE_HEIGHT) break
        page.drawText(line, {
          x: MARGIN, y, size: BODY_SIZE, font, color: rgb(0.15, 0.15, 0.2),
        })
        y -= LINE_HEIGHT
      }
    }
    y -= SECTION_GAP
  }

  // ---- Footer ----
  page.drawText(sanitiseForWinAnsi(footer || ''), {
    x: MARGIN, y: MARGIN / 2, size: 8, font, color: rgb(0.55, 0.55, 0.6),
  })

  return pdf.save()
}

/**
 * Filename-safe slug for the tailored CV download
 * (`jobbpiloten-cv-<company>-<date>.pdf`). ASCII-only so every OS and
 * ATS accepts it.
 */
export function cvFileName(company) {
  const slug = String(company || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const date = new Date().toISOString().slice(0, 10)
  return slug ? `jobbpiloten-cv-${slug}-${date}.pdf` : `jobbpiloten-cv-${date}.pdf`
}
