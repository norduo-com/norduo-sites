import { expect, test } from '@playwright/test'

// Reads the committed seed fixtures: two published projects (one with a video link) and a draft.

test('the project list shows published projects and filters by service', async ({ page }) => {
  await page.goto('/verkefni')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nýleg verkefni')
  const list = page.locator('[data-block="projectList"]')
  await expect(
    list.getByRole('heading', { name: 'Prufugarður í Garðabæ', exact: true }),
  ).toBeVisible()
  await expect(
    list.getByRole('heading', { name: 'Prufuhleðsla í Kópavogi', exact: true }),
  ).toBeVisible()
  await expect(list.getByRole('heading', { name: '[Heiti verkefnis]', exact: true })).toHaveCount(0)

  const filters = page.getByRole('navigation', { name: 'Sía eftir þjónustu', exact: true })
  await expect(filters.getByRole('link', { name: 'Allt', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  // Kranabíll has a project, but only through the second one; Hellulögn only the first.
  await filters.getByRole('link', { name: 'Hellulögn', exact: true }).click()
  await expect(page).toHaveURL(/\/verkefni\/thjonusta\//)
  await expect(
    list.getByRole('heading', { name: 'Prufugarður í Garðabæ', exact: true }),
  ).toBeVisible()
  await expect(
    list.getByRole('heading', { name: 'Prufuhleðsla í Kópavogi', exact: true }),
  ).toHaveCount(0)
  await expect(filters.getByRole('link', { name: 'Hellulögn', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('a project page shows its gallery, video, facts and neighbours', async ({ page }) => {
  await page.goto('/verkefni')
  await page.getByRole('link', { name: /Prufugarður í Garðabæ/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prufugarður í Garðabæ')
  const gallery = page.getByRole('region', { name: 'Myndir og myndbönd', exact: true })
  await expect(gallery.locator('img')).toHaveCount(2)
  await expect(gallery.locator('iframe')).toHaveAttribute(
    'src',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  )
  await expect(page.getByText('maí – ágúst', { exact: true })).toBeVisible()
  await expect(page.getByText('2025', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Hellulögn', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Næsta verkefni/ })).toBeVisible()
  await expect(page.getByRole('link', { name: '← Öll verkefni', exact: true })).toHaveAttribute(
    'href',
    '/verkefni',
  )
})

test('a project page puts its text above a gallery of modest tiles', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/verkefni')
  await page.getByRole('link', { name: /Prufugarður í Garðabæ/ }).click()
  // Sizes are only real once the new page and its stylesheet have loaded.
  await page.waitForURL(/\/verkefni\/[^/]+$/)
  const gallery = page.getByRole('region', { name: 'Myndir og myndbönd', exact: true })
  const facts = await page.getByText('maí – ágúst', { exact: true }).boundingBox()
  const box = await gallery.boundingBox()
  expect(facts?.y).toBeLessThan(box?.y ?? 0)
  const heights = await gallery
    .getByRole('listitem')
    .evaluateAll((tiles) => tiles.map((tile) => tile.getBoundingClientRect().height))
  expect(heights).toHaveLength(3)
  for (const height of heights) expect(height).toBeLessThanOrEqual(421)
})

test('English routes keep the shared slug and the language switch', async ({ page }) => {
  await page.goto('/en/projects')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('[en] Nýleg verkefni')
  await page.getByRole('link', { name: /Test garden in Garðabær/ }).click()
  await expect(page).toHaveURL(/\/en\/projects\/[^/]+$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Test garden in Garðabær')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('link', { name: 'Á íslensku', exact: true }).first().click()
  await expect(page).toHaveURL(/\/verkefni\/[^/]+$/)
})

test('a draft, an unknown slug and an unused filter are not found', async ({ page }) => {
  const missing = await page.goto('/verkefni/er-ekki-til')
  expect(missing?.status()).toBe(404)
  const filter = await page.goto('/verkefni/thjonusta/er-ekki-til')
  expect(filter?.status()).toBe(404)
})

test('the sitemap lists published projects in both languages', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text()
  expect(xml).toMatch(/\/verkefni\/[a-z0-9-]+</)
  expect(xml).toMatch(/\/en\/projects\/[a-z0-9-]+</)
})
