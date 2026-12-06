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

test.describe('the 3D hero', () => {
  test('loads the scene chunk at idle and fades the canvas in', async ({ page }) => {
    const chunks: string[] = []
    page.on('request', (r) => {
      if (/hero-scene-.*\.js/.test(r.url())) chunks.push(r.url())
    })
    await page.goto('/')
    // The poster is in the server HTML; the canvas starts hidden over it.
    await expect(page.locator('[data-hero-poster]')).toHaveCount(1)
    await expect(page.locator('[data-hero-canvas="ready"]')).toBeAttached({ timeout: 15_000 })
    expect(chunks.length).toBeGreaterThan(0)
  })

  test('with reduced motion only the poster shows and three is never downloaded', async ({
    browser,
  }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' })
    const page = await context.newPage()
    const chunks: string[] = []
    page.on('request', (r) => {
      if (/hero-scene-.*\.js/.test(r.url())) chunks.push(r.url())
    })
    await page.goto('/')
    await expect(page.locator('[data-hero-poster]')).toHaveCount(1)
    // Give the idle callback time to fire.
    await page.waitForTimeout(4_000)
    await expect(page.locator('[data-hero-canvas="loading"]')).toBeAttached()
    // The poster image is still showing.
    await expect(page.locator('[data-hero-poster] img')).toHaveCSS('opacity', '1')
    expect(chunks).toEqual([])
    await context.close()
  })
})
