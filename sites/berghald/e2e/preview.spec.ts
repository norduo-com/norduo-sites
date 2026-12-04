import { expect, test } from '@playwright/test'

/** The e2e D1 is shared by the projects of a run, so every name is one no other test uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

test('Forskoða saves a project as Drög and opens it; without the token it is a 404', async ({
  page,
  context,
}) => {
  const title = unique('Forskoðun')
  await page.goto('/vefstjorn/projects/_new')
  await page.getByLabel('Heiti').fill(title)
  await page.getByLabel('Drög').check()

  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Forskoða', exact: true }).click(),
  ])
  await tab.waitForURL(/\/verkefni\/[\w-]+\?forskodun=/)
  await expect(tab.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()

  const url = new URL(tab.url())
  const response = await page.request.get(url.href)
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('private, no-store')
  expect(response.headers()['x-robots-tag']).toBe('noindex')

  // Still a draft: the same page without the token, or with a wrong one, shows no project.
  expect((await page.request.get(url.pathname)).status()).toBe(404)
  const [expires] = (url.searchParams.get('forskodun') ?? '').split('.')
  const bad = await page.request.get(`${url.pathname}?forskodun=${expires ?? ''}.00`)
  expect(bad.status()).toBe(403)
  expect(bad.headers()['cache-control']).toBe('private, no-store')
  expect(await bad.text()).toContain('Forskoðunartengillinn er útrunninn eða ógildur.')

  // The list never shows the draft.
  await page.goto('/verkefni')
  await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0)
})

test('a published project has no Forskoða button', async ({ page }) => {
  await page.goto('/vefstjorn/projects/_new')
  await page.getByLabel('Heiti').fill(unique('Birt'))
  await page.getByLabel('Birt').check()
  await expect(page.getByRole('button', { name: 'Forskoða', exact: true })).toHaveCount(0)
})
