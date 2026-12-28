import { SEED_EDITOR, SEED_NEW_ADMIN, SEED_NEW_EDITOR, type SeedState } from '@norduo/billing/seed'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { seedBilling } from '../scripts/billing-local'

/*
 * Áskrift in each of billing's demo states. The states are one local database that these tests
 * rewrite, so they run one after another and in one project only.
 */
test.describe.configure({ mode: 'serial' })
test.skip(({ isMobile }) => isMobile, 'rewrites the one local billing database')

/** The e2e server's local store (playwright.config.ts). */
const STATE = '.wrangler/e2e'

test.afterAll(() => {
  seedBilling(STATE, 'active')
})

async function open(page: Page, state: SeedState) {
  seedBilling(STATE, state)
  await page.goto('/vefstjorn/subscription')
  await expect(page.getByRole('heading', { name: 'Áskrift', exact: true })).toBeVisible()
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('an active subscription: the next payment line by line, cards and invoices', async ({
  page,
}) => {
  await open(page, 'active')

  const next = region(page, 'Næsta greiðsla')
  await expect(next).toContainText('Mánaðaráskrift frá')
  await expect(next).toContainText('Prufuafsláttur')
  await expect(next).toContainText('Inneign vegna prufu')
  await expect(next).toContainText('375 DKK')
  await expect(next).toContainText('≈ 7.500 ISK')
  await expect(next).toContainText('Visa •••• 1111')

  await expect(region(page, 'Greiðsluleið')).toContainText('Virk')
  await expect(region(page, 'Greiðsluleið')).toContainText('5.400 DKK')
  // The rate is from the last invoice, the first of this month.
  await expect(region(page, 'Greiðsluleið')).toContainText(/\(1 DKK = 20 ISK, 1\. \S+ \d{4}\)/)
  await expect(region(page, 'Greiðslukort')).toContainText('pay.norduo.com')
  await expect(region(page, 'Greiðslukort')).toContainText('Mastercard •••• 4444')
  await expect(region(page, 'Greiðslusaga').getByRole('row')).toHaveCount(4)
  // Nothing can be changed here yet, so nothing looks like it can.
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)

  await page.setViewportSize({ width: 360, height: 800 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)
})

test("the next payment and the main card take the site's fills", async ({ page }) => {
  const fill = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).backgroundImage)

  await open(page, 'active')
  const card = region(page, 'Greiðslukort').getByRole('group', { name: 'Aðalkort', exact: true })
  await expect(card).toContainText('Prufufyrirtækið ehf.')
  expect(await fill(region(page, 'Næsta greiðsla'))).toContain('gradient')
  expect(await fill(card)).toContain('gradient')

  await open(page, 'failed1')
  expect(await fill(region(page, 'Greiðsla sem mistókst'))).toContain('gradient')
})

test('the payment history shows every status without scrolling sideways', async ({ page }) => {
  await open(page, 'failed1')
  const history = region(page, 'Greiðslusaga')

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // Wider content than the card, table or stacked rows, would show up here.
    await expect.poll(() => history.evaluate((card) => card.scrollWidth - card.clientWidth)).toBe(0)
    for (const status of ['Mistókst', 'Greitt']) {
      const badge = history.getByText(status, { exact: true }).filter({ visible: true }).first()
      await badge.scrollIntoViewIfNeeded()
      await expect(badge).toBeInViewport({ ratio: 1 })
    }
  }
})

test('without a card nothing is scheduled', async ({ page }) => {
  await open(page, 'noCard')

  await expect(region(page, 'Næsta greiðsla')).toContainText('Engin greiðsla á dagskrá')
  await expect(region(page, 'Greiðsluleið')).toContainText('Vantar kort')
  // No rate has been stored yet, so none is quoted.
  await expect(region(page, 'Greiðsluleið')).not.toContainText('1 DKK =')
  await expect(region(page, 'Greiðslukort')).toContainText('Ekkert kort skráð')
  await expect(region(page, 'Greiðslusaga')).toContainText('Engar greiðslur enn.')
})

for (const [state, tag, note] of [
  ['failed1', 'Mistókst 1/3', 'Tilraun 1 af 3 mistókst'],
  ['failed3', 'Mistókst 3/3', 'Allar þrjár tilraunirnar mistókust'],
] as const) {
  test(`a failed payment (${state}) shows what happens next`, async ({ page }) => {
    await open(page, state)

    await expect(region(page, 'Greiðsla sem mistókst')).toContainText(note)
    await expect(region(page, 'Greiðsluleið')).toContainText(tag)
    await expect(region(page, 'Hvað gerist næst').getByRole('listitem')).toHaveCount(5)
    await expect(region(page, 'Greiðslusaga')).toContainText('Mistókst')
  })
}

test('a locked site shows what reopens it', async ({ page }) => {
  await open(page, 'locked')

  const panel = region(page, 'Vefurinn er lokaður')
  await expect(panel).toContainText('Til greiðslu')
  await expect(panel).toContainText('1.000 DKK')
  await expect(region(page, 'Greiðsluleið')).toContainText('Lokaður')
  await expect(region(page, 'Hvað gerist næst')).toContainText('Vefnum var lokað')
})

test('an ended subscription says how long the content is kept', async ({ page }) => {
  await open(page, 'ended')

  await expect(region(page, 'Áskrift lokið')).toContainText('Efnið er geymt til')
  await expect(region(page, 'Greiðsluleið')).toContainText('Áskrift lokið')
})

for (const [who, email, state, words, askedForCard] of [
  [
    'an administrator without a card is welcomed once and sent to Áskrift',
    SEED_NEW_ADMIN,
    'noCard',
    'Velkomin, Nanna. Byrjaðu á að skrá greiðslukort',
    true,
  ],
  [
    'an administrator of a paying client is welcomed without asking for a card',
    SEED_NEW_ADMIN,
    'active',
    'Velkomin, Nanna. Þú getur breytt efni vefsins.',
    false,
  ],
  [
    'an editor is welcomed once',
    SEED_NEW_EDITOR,
    'noCard',
    'Velkomin, Nökkvi. Þú getur breytt efni vefsins.',
    false,
  ],
] as const) {
  test(`first visit: ${who}`, async ({ page }) => {
    seedBilling(STATE, state)
    await page.setExtraHTTPHeaders({ 'x-dev-user': email })
    const welcome = page.getByRole('status').filter({ hasText: /Velkomin/ })
    const addCard = welcome.getByRole('link', { name: 'Skrá kort', exact: true })

    await page.goto('/vefstjorn')
    await expect(welcome).toContainText(words)
    await expect(addCard).toHaveCount(askedForCard ? 1 : 0)
    if (askedForCard) {
      await addCard.click()
      await expect(page.getByRole('heading', { name: 'Áskrift', exact: true })).toBeVisible()
    }

    await page.goto('/vefstjorn')
    await expect(page.getByRole('heading', { name: 'Nýlega breytt', exact: true })).toBeVisible()
    await expect(welcome).toHaveCount(0)
  })
}

test('the menu has Áskrift for an administrator, not for an editor', async ({ page }) => {
  seedBilling(STATE, 'active')
  const menu = page.getByRole('navigation')
  const link = menu.getByRole('link', { name: 'Áskrift', exact: true })

  await page.goto('/vefstjorn')
  await link.click()
  await expect(region(page, 'Greiðslukort')).toBeVisible()

  await page.setExtraHTTPHeaders({ 'x-dev-user': SEED_EDITOR })
  await page.goto('/vefstjorn/subscription')
  await expect(page.getByRole('alert')).toHaveText('Aðeins stjórnendur sjá áskriftina.')
  await expect(menu.getByRole('link', { name: 'Stillingar', exact: true })).toBeVisible()
  await expect(link).toHaveCount(0)
})
