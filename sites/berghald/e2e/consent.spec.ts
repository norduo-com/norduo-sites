import { expect, type Page, test } from '@playwright/test'

// The cookie bar (issue #108). Every other spec starts with a stored choice (playwright.config.ts);
// these start as a first-time visitor.
test.use({ storageState: { cookies: [], origins: [] } })

const BAR = { name: 'Vafrakökur', exact: true } as const

async function consentCookie(page: Page) {
  const cookies = await page.context().cookies()
  return cookies.find((c) => c.name === 'berghald_samthykki')
}

test('the server renders no cookie bar, and it shows itself after load', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/')).text()
  expect(html).not.toContain('role="dialog"')
  await page.goto('/')
  const bar = page.getByRole('dialog', BAR)
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Hafna', exact: true })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Samþykkja', exact: true })).toBeVisible()
  await expect(bar.getByRole('link', { name: 'Nánar um vafrakökur', exact: true })).toHaveAttribute(
    'href',
    '/vafrakokur',
  )
  // No choice yet: nothing is stored.
  expect(await consentCookie(page)).toBeUndefined()
})

test('accepting stores the choice for 12 months and the bar stays away', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Samþykkja', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const cookie = await consentCookie(page)
  expect(cookie?.value).toBe('all')
  const year = 60 * 60 * 24 * 365
  expect(cookie?.expires ?? 0).toBeGreaterThan(Date.now() / 1000 + year - 120)
  expect(cookie?.expires ?? 0).toBeLessThan(Date.now() / 1000 + year + 120)
  await page.reload()
  await page.waitForTimeout(1600)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('rejecting stores necessary only', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('necessary')
})

test('the footer link reopens the settings and a changed choice is saved', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  const link = page.getByRole('button', { name: 'Stillingar vafrakaka', exact: true })
  await link.click()
  const bar = page.getByRole('dialog', BAR)
  await expect(bar).toBeFocused()
  const statistics = bar.getByRole('switch', { name: 'Tölfræði', exact: true })
  await expect(statistics).toHaveAttribute('aria-checked', 'false')
  await expect(bar.getByRole('switch', { name: 'Nauðsynleg', exact: true })).toBeDisabled()
  await statistics.click()
  await bar.getByRole('button', { name: 'Vista val', exact: true }).click()
  await expect(bar).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('all')
  // Focus goes back to the link that opened it.
  await expect(link).toBeFocused()
})

test('Esc closes a reopened bar without changing the choice', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Samþykkja', exact: true }).click()
  await page.getByRole('button', { name: 'Stillingar vafrakaka', exact: true }).click()
  await expect(page.getByRole('dialog', BAR)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('all')
})

test('the button on the cookies page opens the settings', async ({ page }) => {
  await page.goto('/vafrakokur')
  await page.getByRole('button', { name: 'Breyta stillingum vafrakaka', exact: true }).click()
  const bar = page.getByRole('dialog', BAR)
  await expect(bar.getByRole('switch', { name: 'Tölfræði', exact: true })).toBeVisible()
})

test('the bar and the footer link are in English under /en', async ({ page }) => {
  await page.goto('/en')
  const bar = page.getByRole('dialog', { name: 'Cookies', exact: true })
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Accept', exact: true })).toBeVisible()
  await bar.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cookie settings', exact: true })).toBeVisible()
})

test('nothing from Google is requested before or after rejecting', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await page.waitForTimeout(500)
  expect(requests.filter((u) => u.includes('google'))).toEqual([])
})
