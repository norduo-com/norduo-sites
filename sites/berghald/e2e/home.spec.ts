import type { Browser, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'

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
    // The poster stays under the canvas while it fades in, then goes.
    await expect(page.locator('[data-hero-poster] img')).toHaveCSS('opacity', '0')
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

test.describe('the hero poster is the first frame of the live scene', () => {
  // With the clock frozen right after the first frame, the poster and the canvas are
  // screenshotted in turn and compared at low resolution: a poster with another framing,
  // zoom or moment would differ by a lot. The numbers are mean differences out of 255.
  for (const [name, width, height] of [
    ['desktop', 1440, 900],
    ['tablet', 820, 1180],
    ['phone', 390, 844],
    ['phone on its side', 844, 390],
  ] as const) {
    test(`${name}: no jump when the canvas takes over`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await page.clock.install({ time: 0 })
      await page.clock.pauseAt(1000)
      await page.goto('/')
      await page.addStyleTag({
        content: `*{transition:none!important;animation:none!important}
          .hero nav,.hero-body,.hero-foot{visibility:hidden!important}`,
      })
      await page.locator('.hero-poster-img').evaluate(async (img: HTMLImageElement) => {
        await img.decode()
      })
      // Run the fake clock until the idle callback has loaded the scene and drawn once.
      const ready = page.locator('[data-hero-canvas="ready"]')
      // In small steps, so the clock stops at the first frame and not a few frames later.
      for (let i = 0; i < 1500 && (await ready.count()) === 0; i++) {
        await page.clock.runFor(8)
        await page.waitForTimeout(8)
      }
      await expect(ready).toBeAttached()
      const stage = page.locator('[data-hero-poster]')
      const style = await page.addStyleTag({ content: '/* swapped below */' })
      const shot = async (css: string) => {
        await style.evaluate((el, c) => (el.textContent = c), css)
        return stage.screenshot()
      }
      const poster = await shot(
        '.hero-poster-img{opacity:1!important;transition:none!important}[data-hero-canvas]{visibility:hidden!important}',
      )
      const canvas = await shot('.hero-poster-img{visibility:hidden!important}')
      const small = (png: Buffer) =>
        sharp(png).resize(96).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const [a, b] = await Promise.all([small(poster), small(canvas)])
      let sum = 0
      for (let i = 0; i < a.data.length; i++) sum += Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0))
      const meanDiff = sum / a.data.length
      console.log(`poster vs first frame, ${name}: ${meanDiff.toFixed(2)}`)
      expect(meanDiff).toBeLessThan(2)
      await context.close()
    })
  }
})

test.describe('the scene follows the viewport when it changes', () => {
  // Loaded on one side, rotated to the other, the frozen scene must look like a page loaded
  // on that side from the start: same layout, same framing (not the one chosen at mount).
  const canvasShot = async (
    browser: Browser,
    [w, h]: [number, number],
    then?: [number, number],
  ) => {
    const context = await browser.newContext({ viewport: { width: w, height: h } })
    const page = await context.newPage()
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(1000)
    await page.goto('/')
    await page.addStyleTag({
      content: `*{transition:none!important;animation:none!important}
        .hero nav,.hero-body,.hero-foot{visibility:hidden!important}
        .hero-poster-img{visibility:hidden!important}`,
    })
    const ready = page.locator('[data-hero-canvas="ready"]')
    for (let i = 0; i < 1500 && (await ready.count()) === 0; i++) {
      await page.clock.runFor(8)
      await page.waitForTimeout(8)
    }
    await expect(ready).toBeAttached()
    if (then) {
      await page.setViewportSize({ width: then[0], height: then[1] })
      // The observer redraws at the same, frozen moment.
      await page.waitForTimeout(300)
    }
    const png = await page.locator('.hero').screenshot()
    await context.close()
    return png
  }
  const meanDiff = async (a: Buffer, b: Buffer) => {
    const small = (png: Buffer) =>
      sharp(png).resize(96, 64, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    const [x, y] = await Promise.all([small(a), small(b)])
    let sum = 0
    for (let i = 0; i < x.length; i++) sum += Math.abs((x[i] ?? 0) - (y[i] ?? 0))
    return sum / x.length
  }

  for (const [name, from, to] of [
    ['portrait to landscape', [390, 844], [844, 390]],
    ['landscape to portrait', [844, 390], [390, 844]],
  ] as const) {
    test(`phone, ${name}`, async ({ browser }) => {
      const rotated = await canvasShot(browser, [...from], [...to])
      const fresh = await canvasShot(browser, [...to])
      const diff = await meanDiff(rotated, fresh)
      console.log(`rotated vs fresh, ${name}: ${diff.toFixed(2)}`)
      expect(diff).toBeLessThan(3)
    })
  }
})

test.describe('the services carousel arrows', () => {
  // The arrows are hidden below 768px; touch layouts scroll by swipe.
  test.skip(({ isMobile }) => isMobile, 'arrows are desktop only')

  const arrows = (page: Page) => {
    const section = page.locator('[data-block="servicesCarousel"]')
    return {
      track: section.locator('.car'),
      prev: section.getByRole('button', { name: 'Fyrri þjónusta', exact: true }),
      next: section.getByRole('button', { name: 'Næsta þjónusta', exact: true }),
    }
  }

  test('both are disabled when every card fits', async ({ page }) => {
    await page.goto('/')
    const { prev, next } = arrows(page)
    await expect(prev).toBeDisabled()
    await expect(next).toBeDisabled()
  })

  test('previous is disabled at the start, next at the end', async ({ page }) => {
    await page.goto('/')
    const { track, prev, next } = arrows(page)
    // Make the cards wide enough that the row overflows: the observer has to pick it up.
    await page.addStyleTag({ content: '.scard { flex-basis: 70vw !important; }' })
    await expect(next).toBeEnabled()
    await expect(prev).toBeDisabled()
    await expect(next).toHaveCSS('cursor', 'pointer')

    await next.click()
    await expect(prev).toBeEnabled()
    await expect(next).toBeDisabled()
    await expect(prev).toHaveCSS('cursor', 'pointer')
    await expect(next).toHaveCSS('cursor', 'default')
    // Focus moves on to the button that is still usable instead of getting lost.
    await expect(prev).toBeFocused()
    expect(await track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)

    await prev.click()
    await expect(prev).toBeDisabled()
    await expect(next).toBeEnabled()
    await expect(next).toBeFocused()

    // A disabled arrow is dimmed, has the default cursor and no hover fill.
    await expect(prev).toHaveCSS('opacity', '0.5')
    await expect(prev).toHaveCSS('cursor', 'default')
    await prev.hover({ force: true })
    await expect(prev).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    // A live one keeps the fill on hover.
    await next.hover()
    await expect(next).toHaveCSS('opacity', '1')
    await expect(next).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  })

  test('the state follows a drag of the row and a resize', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 })
    await page.goto('/')
    const { track, prev, next } = arrows(page)
    await page.addStyleTag({ content: '.scard { flex-basis: 500px !important; }' })
    await expect(next).toBeEnabled()
    await track.evaluate((el) => {
      el.scrollLeft = el.scrollWidth
    })
    await expect(next).toBeDisabled()
    await expect(prev).toBeEnabled()
    // Wide enough for everything: both off again.
    await page.setViewportSize({ width: 1600, height: 900 })
    await expect(prev).toBeDisabled()
    await expect(next).toBeDisabled()
  })
})
