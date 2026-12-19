import { expect, test } from '@playwright/test'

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
