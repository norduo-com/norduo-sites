import { expect, test } from '@playwright/test'

test('a click anywhere in a table row opens its item', async ({ page }) => {
  await page.goto('/vefstjorn/projects')
  // The first row is the headings.
  const row = page.getByRole('row').nth(1)
  await row.getByRole('cell').last().click()
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/.+/)
})
