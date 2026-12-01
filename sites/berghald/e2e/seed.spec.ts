import { expect, test } from '@playwright/test'

// Content from seed/fixtures, loaded by global-setup.ts before every run.

test('the seeded equipment shows on the home page, drafts left out', async ({ page }) => {
  await page.goto('/')
  const equipment = page.getByRole('region', { name: 'Tækin okkar', exact: true })
  await expect(
    equipment.getByRole('heading', { name: 'Prufukranabíll', exact: true }),
  ).toBeVisible()
  await expect(equipment.getByRole('img', { name: 'Kranabíll', exact: true })).toBeVisible()
  await expect(page.getByText('[Heiti tækis]', { exact: true })).toHaveCount(0)
})

test('English from the seed is shown as written', async ({ page }) => {
  await page.goto('/en')
  await expect(page.getByRole('heading', { name: 'Test crane truck', exact: true })).toBeVisible()
})

test('Vefstjórn lists the seeded projects with their photos', async ({ page }) => {
  await page.goto('/vefstjorn/projects')
  await page.getByRole('button', { name: /Prufugarður í Garðabæ/ }).click()
  const items = page
    .getByRole('group', { name: 'Myndir og myndbönd', exact: true })
    .getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0).getByRole('radio', { name: 'Forsíðumynd', exact: true })).toBeChecked()
  await expect(items.nth(2)).toContainText('https://youtu.be/dQw4w9WgXcQ')
})
