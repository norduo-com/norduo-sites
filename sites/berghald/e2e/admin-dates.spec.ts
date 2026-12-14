import { expect, test } from '@playwright/test'

// Chromium has no Icelandic date data, so these fail if the admin leaves dates to the browser.
test('the latest edits are dated in Icelandic', async ({ page }) => {
  await page.goto('/vefstjorn')
  const latest = page.getByRole('region', { name: 'Nýlega breytt', exact: true })
  await expect(latest.getByRole('link').first()).toContainText(
    /\d{1,2}\. (janúar|febrúar|mars|apríl|maí|júní|júlí|ágúst|september|október|nóvember|desember) kl\. \d\d:\d\d/,
  )
})

test('a date is picked by day, Icelandic month and year', async ({ page }) => {
  await page.goto('/vefstjorn/pages/privacy')
  const date = page.getByRole('group', { name: 'Síðast breytt', exact: true })
  const month = date.getByRole('combobox', { name: 'Mánuður', exact: true })
  await expect(month.locator('option:checked')).toHaveText('desember')

  // A date with a part missing is refused, so nothing is saved here.
  await date.getByRole('textbox', { name: 'Ár', exact: true }).fill('')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(date.getByText('Ógilt gildi.', { exact: true })).toBeVisible()
})
