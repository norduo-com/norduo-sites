import { expect, test } from '@playwright/test'

// iPad mini and iPad in landscape, then short and ordinary desktop windows.
const SIZES = [
  { width: 1133, height: 744 },
  { width: 1024, height: 768 },
  { width: 1280, height: 700 },
  { width: 1440, height: 821 },
  { width: 1440, height: 930 },
  { width: 1920, height: 700 },
]

// English too: its thank-you heading is longer and wraps.
for (const size of SIZES) {
  for (const path of ['/', '/en', '/takk-fyrir', '/en/thank-you']) {
    test(`the green box on ${path} fits a ${String(size.width)}×${String(size.height)} screen`, async ({
      page,
    }) => {
      await page.setViewportSize(size)
      await page.goto(path)
      const box = await page.locator('header > div').boundingBox()
      if (!box) throw new Error('No header box')
      expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(size.height)
    })
  }
}
