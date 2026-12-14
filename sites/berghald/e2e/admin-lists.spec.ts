import { expect, test } from '@playwright/test'

test('a click anywhere in a table row opens its item', async ({ page }) => {
  await page.goto('/vefstjorn/projects')
  // The first row is the headings.
  const row = page.getByRole('row').nth(1)
  await row.getByRole('cell').last().click()
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/.+/)
})

test('Cmd or Ctrl-click in a table row opens its item in a new tab', async ({ page, context }) => {
  await page.goto('/vefstjorn/projects')
  const cell = page.getByRole('row').nth(1).getByRole('cell').last()
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    cell.click({ modifiers: ['ControlOrMeta'] }),
  ])
  await expect(tab).toHaveURL(/\/vefstjorn\/projects\/.+/)
  await expect(page).toHaveURL(/\/vefstjorn\/projects$/)
})
