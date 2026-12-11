import { expect, test } from '@playwright/test'

// Each test sets its own width, so once is enough.
test.skip(({ isMobile }) => isMobile, 'the desktop project edits the home page afterwards')

// The line shows from 1101px; below that the steps wrap and it is hidden.
for (const width of [1101, 1440, 1920]) {
  test(`the line through the steps ends in the last circle at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const steps = page.locator('[data-block="steps"] .steps')
    // How far the line's ends are from the centres of the first and last circles.
    const misses = () =>
      steps.evaluate((el) => {
        const rail = el.querySelector('.rail')?.getBoundingClientRect()
        const circles = [...el.querySelectorAll('.step .ico')].map((c) => c.getBoundingClientRect())
        const centre = (c?: DOMRect) => (c ? c.left + c.width / 2 : 0)
        return {
          start: Math.abs((rail?.left ?? 0) - centre(circles[0])),
          end: Math.abs((rail?.right ?? 0) - centre(circles.at(-1))),
        }
      })
    const asSeeded = await misses()
    expect(asSeeded.start).toBeLessThan(1)
    expect(asSeeded.end).toBeLessThan(1)

    // Editors choose how many steps there are, so try one fewer.
    await steps.evaluate((el) => {
      const all = el.querySelectorAll('.step')
      all[all.length - 1]?.remove()
      ;(el as HTMLElement).style.setProperty('--n', String(all.length - 1))
    })
    const fewer = await misses()
    expect(fewer.start).toBeLessThan(1)
    expect(fewer.end).toBeLessThan(1)
  })
}

for (const path of ['/', '/en']) {
  test(`the photo upload button on ${path} has room around its icon and label`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto(path)
    const room = await page.locator('.drop label.btn').evaluate((label) => {
      const box = label.getBoundingClientRect()
      const content = document.createRange()
      content.selectNodeContents(label)
      const inner = content.getBoundingClientRect()
      const zone = label.parentElement?.getBoundingClientRect()
      return {
        left: inner.left - box.left,
        right: box.right - inner.right,
        outside: box.right - (zone?.right ?? 0),
      }
    })
    expect(room.left).toBeGreaterThanOrEqual(16)
    expect(room.right).toBeGreaterThanOrEqual(16)
    expect(room.outside).toBeLessThanOrEqual(0)
  })
}
