import { expect } from '@playwright/test'

/**
 * Round-98 — /settings accordion helper for the E2E specs.
 *
 * The Inställningar page groups its cards into collapsible sections
 * (Profil, Personuppgifter, Karriärprofil, MediPlus Auto-Fill,
 * Prenumeration, Aviseringar, AI-skydd, Språk, Data & exporter). A field
 * inside a collapsed section is still in the DOM but not interactable
 * (the panel is height-collapsed AND `inert`), so specs must expand the
 * owning section first.
 *
 * `openSettingsSection` clicks the real section header — the same thing a
 * user does — rather than seeding `jobbpiloten.settings.openSection` in
 * localStorage, so the specs keep exercising the accordion behaviour
 * itself instead of bypassing it.
 *
 * It is idempotent: it reads `aria-expanded` first and only clicks when
 * the section is collapsed. Clicking an already-open header would
 * collapse it and break the very interaction the caller is about to do.
 */
export const PROFIL_SECTIONS = ['profil', 'personal', 'career', 'autofill']
export const SETTINGS_SECTIONS = ['prenumeration', 'aviseringar', 'ai', 'sprak', 'data']
export const SETTINGS_SECTION_IDS = [...PROFIL_SECTIONS, ...SETTINGS_SECTIONS]

export async function openSettingsSection(page, sectionId) {
  const isSettingsGroup = SETTINGS_SECTIONS.includes(sectionId)
  const destTestId = isSettingsGroup
    ? 'settings-destination-installningar'
    : 'settings-destination-profil'
  const header = page.getByTestId(`settings-section-${sectionId}`)
  // The settings page splits sections into two destinations (Profil /
  // Inställningar). Switch to the right destination first so the section
  // header is actually rendered (hidden groups are not interactable).
  if (!(await header.isVisible().catch(() => false))) {
    await page.getByTestId(destTestId).click()
  }
  // Headers only mount once /api/profile resolves (the page renders a
  // skeleton first), so wait for the header, not just the navigation.
  await header.waitFor({ state: 'visible', timeout: 20_000 })

  if ((await header.getAttribute('aria-expanded')) !== 'true') {
    await header.click()
  }
  await expect(header).toHaveAttribute('aria-expanded', 'true')

  // The panel animates grid-template-rows 0fr → 1fr over 300 ms and the
  // `inert` gate is removed in the same commit. Waiting for the gate to
  // clear guarantees the caller's next click lands on a real element.
  const panel = page.locator(`#settings-section-${sectionId}-panel`)
  await expect.poll(async () => panel.getAttribute('inert'), { timeout: 10_000 }).toBeNull()

  return header
}
