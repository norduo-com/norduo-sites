import { expect, type Page, test } from '@playwright/test'

// Content from seed/fixtures, loaded by global-setup.ts before every run.

/** A service's card, found by its heading (services have no readable slug to put in an id). */
const card = (page: Page, name: string) =>
  page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) })

test('Þjónusta lists the seeded services, with a jump menu and a quote link each', async ({
  page,
}) => {
  await page.goto('/thjonusta')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Þjónustan okkar', exact: true }),
  ).toBeVisible()

  const jump = page.getByRole('navigation', { name: 'Þjónustur', exact: true })
  await expect(jump.getByRole('link')).toHaveCount(3)

  const paving = card(page, 'Hellulögn')
  await expect(paving.getByRole('listitem').filter({ hasText: /^Innkeyrslur$/ })).toBeVisible()
  await expect(
    paving.getByRole('img', { name: 'Nýlagðar hellur við hús', exact: true }),
  ).toBeVisible()
  await expect(paving.getByRole('link', { name: 'Fáðu tilboð', exact: true })).toHaveAttribute(
    'href',
    /^\/\?job=[\w-]+#tilbod$/,
  )
})

test('"Sjá verkefni" shows only on a service with the toggle on and a published project', async ({
  page,
}) => {
  await page.goto('/thjonusta')
  await expect(
    card(page, 'Hleðsla').getByRole('link', { name: 'Sjá verkefni', exact: true }),
  ).toHaveAttribute('href', /^\/verkefni\/thjonusta\/[\w-]+$/)
  await expect(
    card(page, 'Kranabíll').getByRole('link', { name: 'Sjá verkefni', exact: true }),
  ).toHaveCount(0)
})

test('each service card has its slug as id, the anchor the home page links to', async ({
  page,
}) => {
  await page.goto('/thjonusta')
  const jump = page.getByRole('navigation', { name: 'Þjónustur', exact: true })
  const hrefs = await jump
    .getByRole('link')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  expect(hrefs).toHaveLength(3)
  for (const href of hrefs) {
    await expect(page.locator(`article[id="${href?.slice(1)}"]`)).toHaveCount(1)
  }
})

test('the English page shows the translated names and links within /en', async ({ page }) => {
  await page.goto('/en/services')
  const paving = card(page, 'Paving')
  await expect(paving).toBeVisible()
  await expect(paving.getByRole('link', { name: 'Get a quote', exact: true })).toHaveAttribute(
    'href',
    /^\/en\?job=[\w-]+#tilbod$/,
  )
})
