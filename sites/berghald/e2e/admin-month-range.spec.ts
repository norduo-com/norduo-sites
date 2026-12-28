import { expect, test } from '@playwright/test'

import { openKeepingHeight } from './admin'

// A month and year picker has Icelandic month names and keys, in every browser and size.
test('a month and year is picked with the keyboard, in Icelandic', async ({ page }) => {
  await page.goto('/vefstjorn/projects/_new')
  const period = page.getByRole('group', { name: 'Verktími', exact: true })
  await expect(period.getByRole('button')).toHaveCount(2)

  const from = period.getByRole('button', { name: /^Frá / })
  await from.focus()
  await page.keyboard.press('Enter')
  const panel = period.getByRole('group', { name: /^Mánuðir ársins / })
  const months = panel.getByRole('button', { name: /^[a-zæðþöáéíóúý]+$/ })
  await expect(months).toHaveCount(12)
  await expect(months.first()).toHaveText('janúar')
  await expect(months.last()).toHaveText('desember')

  // Focus starts in the months; the arrows move, Enter picks and returns to the button.
  // eslint-disable-next-line norduo/no-scroll-keys -- the picker handles Home, so nothing scrolls
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(panel.getByRole('button', { name: 'maí', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel).toBeHidden()
  await expect(from).toBeFocused()
  await expect(from).toContainText(/^maí \d{4}$/)

  // Esc closes without picking.
  await page.keyboard.press('Enter')
  await page.keyboard.press('PageUp')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(from).toBeFocused()
  await expect(from).toContainText(/^maí \d{4}$/)
})

// The panel floats: the card behind it keeps its height, and the panel is never cut off by the
// card or the screen, for the start and the end alike.
for (const end of ['Frá', 'Til'] as const) {
  test(`the ${end} panel floats over the card and fits on screen`, async ({ page }) => {
    await page.goto('/vefstjorn/projects/_new')
    const period = page.getByRole('group', { name: 'Verktími', exact: true })
    const card = page.locator('.vs-card', { has: period }).last()
    const panel = period.getByRole('group', { name: /^Mánuðir ársins / })
    const opener = period.getByRole('button', { name: new RegExp(`^${end} `) })
    await openKeepingHeight(card, opener, panel)

    const box = await panel.boundingBox()
    const screen = page.viewportSize()
    expect(box?.x).toBeGreaterThanOrEqual(0)
    expect(box?.y).toBeGreaterThanOrEqual(0)
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(screen?.width ?? 0)
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(screen?.height ?? 0)
    // Nothing covers the last month: a press on it picks it.
    await panel.getByRole('button', { name: 'desember', exact: true }).click({ trial: true })

    // Both year arrows have their icon in the middle of the round button.
    for (const name of ['Fyrra ár', 'Næsta ár']) {
      const arrow = panel.getByRole('button', { name, exact: true })
      const button = await arrow.boundingBox()
      const icon = await arrow.locator('svg').boundingBox()
      expect(
        Math.abs(
          (icon?.x ?? 0) + (icon?.width ?? 0) / 2 - (button?.x ?? 0) - (button?.width ?? 0) / 2,
        ),
      ).toBeLessThan(1)
      expect(
        Math.abs(
          (icon?.y ?? 0) + (icon?.height ?? 0) / 2 - (button?.y ?? 0) - (button?.height ?? 0) / 2,
        ),
      ).toBeLessThan(1)
    }
  })
}
