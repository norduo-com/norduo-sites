import { expect, test } from '@playwright/test'

// Content from seed/fixtures (pages/thankYou.json, privacy.json, cookies.json, notFound.json).

test('the thank-you page shows the next steps and is kept out of search', async ({ page }) => {
  await page.goto('/takk-fyrir')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Takk fyrir fyrirspurnina')
  const steps = page.locator('[data-block="steps"]')
  await expect(steps.getByRole('heading', { level: 3 })).toHaveCount(3)
  // Plain cards: no icons, no 01 02 03.
  await expect(steps.locator('svg')).toHaveCount(0)
  await expect(steps.getByText(/^0\d$/)).toHaveCount(0)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
})

test('the privacy page shows its text and the date set by hand', async ({ page }) => {
  await page.goto('/personuvernd')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Persónuverndarstefna')
  await expect(page.getByRole('heading', { name: 'Ábyrgðaraðili', exact: true })).toBeVisible()
  await expect(page.getByText('Síðast breytt: 1. desember 2026', { exact: true })).toBeVisible()
})

test('the cookie page lists the cookies the site sets', async ({ page }) => {
  await page.goto('/vafrakokur')
  const table = page.locator('[data-block="cookieTable"]')
  await expect(table.getByRole('row')).toHaveCount(4)
  await expect(
    table.getByRole('rowheader', { name: 'berghald_samthykki', exact: true }),
  ).toBeVisible()
  await expect(table.getByRole('rowheader', { name: '_ga_<ID>', exact: true })).toBeVisible()
  await expect(page.getByText('Síðast breytt: 1. desember 2026', { exact: true })).toBeVisible()
})

test('the English policy pages use English labels and dates', async ({ page }) => {
  await page.goto('/en/cookies')
  await expect(page.getByText('Last changed: 1 December 2026', { exact: true })).toBeVisible()
  await expect(
    page
      .locator('[data-block="cookieTable"]')
      .getByRole('columnheader', { name: 'Lifetime', exact: true }),
  ).toBeVisible()
  await page.goto('/en/privacy')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy policy')
})

test('an unknown path shows the 404 page with a 404 status, in the path locale', async ({
  page,
}) => {
  const response = await page.goto('/thetta-er-ekki-til')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Þessi síða er ekki til')
  // No way back and no quote box: just the page and the footer.
  await expect(page.getByRole('link', { name: 'Fara á forsíðu', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Viltu fá tilboð?', exact: true })).toHaveCount(0)
  await expect(page.getByRole('contentinfo')).toBeVisible()

  const en = await page.goto('/en/nope')
  expect(en?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toContainText("This page doesn't exist")
  await expect(page.getByRole('link', { name: 'Go to the home page', exact: true })).toHaveCount(0)
})

test('a long Icelandic page heading fits a 360px screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['/personuvernd', '/vafrakokur', '/takk-fyrir']) {
    await page.goto(path)
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toBeVisible()
    const fits = await h1.evaluate((el) => el.scrollWidth <= el.clientWidth)
    expect(fits).toBe(true)
    const noSideScroll = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    )
    expect(noSideScroll).toBe(true)
  }
})
