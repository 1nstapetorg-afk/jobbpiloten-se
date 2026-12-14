import { test, expect } from './_fixtures/auth'

test.describe('Settings navigation: every entry point', () => {
  test('avatar menu Profil navigates to /settings?group=profil', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-header-greeting"]', { state: 'visible', timeout: 20_000 })
    await page.getByTestId('dashboard-header-greeting').click()
    await page.getByRole('menuitem', { name: /Min profil/i }).click()
    await page.waitForURL((url) => url.pathname === '/settings' && url.searchParams.get('group') === 'profil', { timeout: 60_000 })
    const u = new URL(page.url())
    expect(u.pathname).toBe('/settings')
    expect(u.searchParams.get('group')).toBe('profil')
    await expect(page.getByTestId('settings-destination-profil')).toBeVisible({ timeout: 20_000 })
  })

  test('avatar menu Inställningar navigates to /settings?group=installningar', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-header-greeting"]', { state: 'visible', timeout: 20_000 })
    await page.getByTestId('dashboard-header-greeting').click()
    await page.getByRole('menuitem', { name: /Inställningar/i }).click()
    await page.waitForURL((url) => url.pathname === '/settings' && url.searchParams.get('group') === 'installningar', { timeout: 60_000 })
    const u = new URL(page.url())
    expect(u.pathname).toBe('/settings')
    expect(u.searchParams.get('group')).toBe('installningar')
    await expect(page.getByTestId('settings-destination-installningar')).toBeVisible({ timeout: 20_000 })
  })

  test('settings-internal controls switch both destinations without dashboard', async ({ page }) => {
    await page.goto('/settings?group=profil')
    await page.waitForSelector('[data-testid="settings-root"]', { state: 'visible', timeout: 20_000 })
    await page.getByTestId('settings-destination-installningar').click()
    await page.waitForURL((url) => url.pathname === '/settings' && url.searchParams.get('group') === 'installningar', { timeout: 30_000 })
    let u = new URL(page.url())
    expect(u.pathname).toBe('/settings')
    expect(u.searchParams.get('group')).toBe('installningar')

    await page.getByTestId('settings-destination-profil').click()
    await page.waitForURL((url) => url.pathname === '/settings' && url.searchParams.get('group') === 'profil', { timeout: 30_000 })
    u = new URL(page.url())
    expect(u.pathname).toBe('/settings')
    expect(u.searchParams.get('group')).toBe('profil')
  })

  test('direct load, refresh, and back/forward preserve destination', async ({ page }) => {
    await page.goto('/settings?group=installningar')
    await page.waitForSelector('[data-testid="settings-root"]', { state: 'visible', timeout: 20_000 })
    let u = new URL(page.url())
    expect(u.searchParams.get('group')).toBe('installningar')

    await page.reload()
    await page.waitForSelector('[data-testid="settings-root"]', { state: 'visible', timeout: 20_000 })
    u = new URL(page.url())
    expect(u.searchParams.get('group')).toBe('installningar')

    await page.goto('/settings?group=profil')
    await page.waitForSelector('[data-testid="settings-root"]', { state: 'visible', timeout: 20_000 })
    await page.goBack()
    await page.waitForURL((url) => url.searchParams.get('group') === 'installningar', { timeout: 30_000 })
    u = new URL(page.url())
    expect(u.searchParams.get('group')).toBe('installningar')
  })

  test('unsaved form state is preserved while switching groups', async ({ page }) => {
    await page.goto('/settings?group=profil')
    await page.getByTestId('settings-section-personal').click()
    await page.waitForSelector('[data-testid="settings-fullName"]', { state: 'visible', timeout: 20_000 })
    await page.getByTestId('settings-fullName').fill('Test Namn Bevarad')
    await page.getByTestId('settings-destination-installningar').click()
    await page.waitForURL((url) => url.searchParams.get('group') === 'installningar', { timeout: 30_000 })
    await page.getByTestId('settings-destination-profil').click()
    await page.waitForURL((url) => url.searchParams.get('group') === 'profil', { timeout: 30_000 })
    await expect(page.getByTestId('settings-fullName')).toHaveValue('Test Namn Bevarad', { timeout: 10_000 })
  })
})
