import { expect, test } from '@playwright/test'

// Content from seed/fixtures (pages/about.json, team.json, equipment.json).

test('the about page shows its story, values, team and equipment', async ({ page }) => {
  await page.goto('/um-okkur')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fjölskyldufyrirtæki')

  const story = page.locator('[data-block="story"]')
  await expect(
    story.getByRole('heading', { name: 'Hvernig fyrirtækið varð til', exact: true }),
  ).toBeVisible()
  await expect(story.getByRole('img')).toHaveCount(3)
  await expect(
    story.getByRole('link', { name: 'Sjá verkefnin okkar', exact: true }),
  ).toHaveAttribute('href', '/verkefni')

  const values = page.locator('[data-block="values"]')
  await expect(values.getByRole('listitem')).toHaveCount(3)
  await expect(values.getByRole('heading', { name: 'Eigin tæki', exact: true })).toBeVisible()

  const equipment = page.locator('[data-block="equipment"]')
  await expect(
    equipment.getByRole('heading', { name: 'Prufukranabíll', exact: true }),
  ).toBeVisible()
  // The draft item is left out.
  await expect(equipment.getByText('[Heiti tækis]', { exact: true })).toHaveCount(0)
})

test('a team member shows a phone number only when "Sýna símanúmer á vefnum" is on', async ({
  page,
}) => {
  await page.goto('/um-okkur')
  const team = page.locator('[data-block="team"]')
  await expect(team.getByRole('heading', { name: 'Prufa Prófsdóttir', exact: true })).toBeVisible()
  await expect(team.getByRole('link', { name: '555 0101', exact: true })).toHaveAttribute(
    'href',
    'tel:+3545550101',
  )
  await expect(team.getByRole('heading', { name: 'Prófi Prufuson', exact: true })).toBeVisible()
  await expect(team.getByText('555 0102', { exact: true })).toHaveCount(0)
  // The number of someone who keeps it hidden is not in the page's data either.
  expect(await page.content()).not.toContain('555 0102')
})

test('the English about page shows the same blocks', async ({ page }) => {
  await page.goto('/en/about')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('[data-block="story"]')).toBeVisible()
  // The story button's Icelandic link ("/verkefni") points to the English page.
  await expect(page.locator('[data-block="story"]').getByRole('link').last()).toHaveAttribute(
    'href',
    '/en/projects',
  )
  await expect(page.locator('[data-block="team"]').getByRole('listitem')).toHaveCount(2)
})
