import { expect, test } from '@playwright/test'

// The header comes from seed/fixtures/pages/home.json. The blocks below it are edited by
// pages.spec.ts, so their checks live there; this file reads nothing that spec changes.

test('the hero shows the heading, the lead-in to the words and a way down', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Við mótum lóðina þína')
  await expect(page.getByText('Við sjáum um', { exact: true })).toBeVisible()
  // Screen readers get every word once; the rolling pill is hidden from them.
  await expect(
    page.locator('.sr-only', { hasText: /hellulagnir, hleðslur, kranavinnu/ }),
  ).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Skrunaðu niður', exact: true })).toHaveAttribute(
    'href',
    '#main',
  )
})

test('the hero words roll on after hydration', async ({ page }) => {
  await page.goto('/')
  const roll = page.locator('.words > span')
  const transform = () => roll.evaluate((el) => getComputedStyle(el).transform)
  const first = await transform()
  await expect.poll(transform, { timeout: 10_000 }).not.toBe(first)
})

test('the page never scrolls sideways', async ({ page }) => {
  await page.goto('/')
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})
