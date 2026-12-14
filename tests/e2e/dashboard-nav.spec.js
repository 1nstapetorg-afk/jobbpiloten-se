import { test, expect } from './_fixtures/auth'

/**
 * E2E spec for the dashboard \u2192 settings navigation.
 *
 * Covers the small but important UI affordance introduced alongside
 * /settings: the gear icon in the dashboard nav. Without this test the
 * icon could silently disappear on a redesign without anyone noticing.
 */

test.describe('Dashboard nav: gear icon', () => {
  test('gear icon is visible on /dashboard', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-open-settings"]', {
      state: 'visible',
      timeout: 20_000,
    })
    await expect(page.locator('[data-testid="dashboard-open-settings"]')).toHaveAttribute(
      'aria-label',
      /(?:Ö|ö|O|o)ppna inst.llningar/,
    )
  })

  test('clicking gear icon navigates to /settings', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-open-settings"]', {
      state: 'visible',
      timeout: 20_000,
    })
    await page.locator('[data-testid="dashboard-open-settings"]').click()
    // The gear icon opens the Inställningar destination, so the group
    // query param must be present rather than relying on the /settings
    // default.
    await page.waitForURL(
      (url) => url.pathname === '/settings' && url.searchParams.get('group') === 'installningar',
      { timeout: 30_000 },
    )
    const settingsUrl = new URL(page.url())
    expect(settingsUrl.pathname).toBe('/settings')
    expect(settingsUrl.searchParams.get('group')).toBe('installningar')
    await expect(page.getByRole('heading', { name: /Inställningar/i })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('settings-destination-installningar')).toBeVisible({ timeout: 20_000 })
  })

  test('settings page has a back-to-dashboard link', async ({ page }) => {
    await page.goto('/settings')
    await page.waitForSelector('[data-testid="settings-back-to-dashboard"]', {
      state: 'visible',
      timeout: 20_000,
    })
    await page.locator('[data-testid="settings-back-to-dashboard"]').click()
    await page.waitForURL('**/dashboard', { timeout: 15_000 })
    expect(page.url()).toMatch(/\/dashboard$/)
  })
})
