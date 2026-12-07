import { expect, type Page, test } from '@playwright/test'

// Content from seed/fixtures. The page container caps content at 1360px (1440px minus two 40px
// gutters) and centres it; below 1440px it is just the gutter (docs/spacing-system.md).

const MAX_CONTENT = 1360

const PAGES = [
  '/',
  '/thjonusta',
  '/verkefni',
  '/um-okkur',
  '/takk-fyrir',
  '/personuvernd',
  '/vafrakokur',
  '/nope',
  '/en',
  '/en/services',
  '/en/projects',
  '/en/about',
  '/en/thank-you',
  '/en/privacy',
  '/en/cookies',
  '/en/nope',
]

/** The width and left/right gaps of what sits in the page container, padding left out. */
async function boxes(page: Page) {
  return page.evaluate(() => {
    const win = window.innerWidth
    // The header, the main block, the CTA box and the footer, as long as they have content.
    const els = [
      ...document.querySelectorAll<HTMLElement>('body header:has(nav), main, section.wrap, footer'),
    ].filter((el) => el.getBoundingClientRect().height > 0)
    return els.map((el) => {
      const r = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      // A container carries the gutter as padding; a box inside one has none of its own.
      const pad = (side: 'Left' | 'Right') =>
        el.classList.contains('wrap') ? Number.parseFloat(style[`padding${side}`]) || 0 : 0
      const left = r.left + pad('Left')
      const right = win - r.right + pad('Right')
      return {
        tag: el.tagName.toLowerCase(),
        width: r.width - pad('Left') - pad('Right'),
        left,
        right,
      }
    })
  })
}

for (const width of [1920, 2560]) {
  test(`content is centred and at most ${String(MAX_CONTENT)}px wide at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 })
    for (const path of PAGES) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const found = await boxes(page)
      expect(found.length, path).toBeGreaterThan(1)
      for (const box of found) {
        const where = `${path} <${box.tag}>`
        expect(box.width, where).toBeLessThanOrEqual(MAX_CONTENT + 0.5)
        expect(Math.abs(box.left - box.right), where).toBeLessThanOrEqual(1)
      }
      // The header and the footer fill the full 1360px; nothing gets narrower than the cap.
      expect(found[0]?.width, path).toBeGreaterThan(MAX_CONTENT - 1)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        path,
      ).toBe(true)
    }
  })

  test(`a project page is centred and at most ${String(MAX_CONTENT)}px wide at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/verkefni')
    await page.getByRole('link', { name: /Prufugarður í Garðabæ/ }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prufugarður í Garðabæ')
    // Wait for the page to settle after the client-side navigation.
    await expect
      .poll(async () => (await boxes(page)).every((b) => b.width <= MAX_CONTENT + 0.5))
      .toBe(true)
    for (const box of await boxes(page)) {
      expect(Math.abs(box.left - box.right)).toBeLessThanOrEqual(1)
    }
  })
}

test('at 1440px and below the content still fills the width inside the gutter', async ({
  page,
}) => {
  // The gutter is clamp(16px, 3vw, 40px): 40px at 1440px, 33px at 1100px.
  for (const [width, gutter] of [
    [1440, 40],
    [1100, 33],
    [768, 23],
    [390, 16],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    // The box inside the header container, which starts after the gutter.
    const header = await page.locator('body header:has(nav) > *').first().boundingBox()
    expect(header?.x, String(width)).toBeCloseTo(gutter, 0)
    expect(header?.width, String(width)).toBeCloseTo(width - 2 * gutter, 0)
  }
})
