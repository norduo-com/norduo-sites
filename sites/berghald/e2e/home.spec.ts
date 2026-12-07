import type { Page } from '@playwright/test'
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

test.describe('the hero box on phones', () => {
  const box = async (page: Page) =>
    page.evaluate(() => {
      const r = (sel: string) => {
        const b = document.querySelector(sel)?.getBoundingClientRect()
        return b && { top: b.top, bottom: b.bottom, left: b.left, right: b.right }
      }
      return {
        vh: window.innerHeight,
        hero: r('.hero'),
        nav: r('.hero nav'),
        stage: r('.hero-stage'),
        foot: r('.hero-foot'),
        h1: r('.hero h1'),
      }
    })

  test('portrait: sized to its content, with no empty gap above the scene', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    await page.goto('/')
    const m = await box(page)
    expect(m.hero && m.hero.bottom - m.hero.top).toBeLessThan(m.vh - 60)
    // The scene starts right under the menu.
    expect((m.stage?.top ?? 0) - (m.nav?.bottom ?? 0)).toBeLessThanOrEqual(8)
    expect(m.foot?.bottom).toBeLessThanOrEqual(m.hero?.bottom ?? 0)
    await context.close()
  })

  for (const [width, height] of [
    [667, 375],
    [844, 390],
    [932, 430],
  ] as const) {
    test(`landscape ${String(width)}x${String(height)}: the whole box fits inside the gutters`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.goto('/')
      const m = await box(page)
      // The page gutter above (16px) and a gap below, never touching either edge.
      expect(m.hero?.top).toBeGreaterThanOrEqual(15)
      expect(m.hero?.bottom).toBeLessThanOrEqual(m.vh - 15)
      expect(m.foot?.bottom).toBeLessThanOrEqual(m.hero?.bottom ?? 0)
      expect(m.h1?.top).toBeGreaterThanOrEqual(m.nav?.bottom ?? 0)
      // The poster for this framing, and the live scene leaves the left half to the text.
      expect(
        await page
          .locator('[data-hero-poster] img')
          .evaluate((i: HTMLImageElement) => i.currentSrc),
      ).toContain('poster-ls')
      await context.close()
    })
  }
})
