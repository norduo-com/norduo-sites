import { readFile } from 'node:fs/promises'
import { crc32 } from 'node:zlib'

import { SEED_EDITOR, type SeedState } from '@norduo/billing/seed'
import type { SubscriptionView } from '@norduo/cms/subscription'
import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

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
  // What can be done here: save the invoices, and add a card.
  await expect(page.getByRole('main').getByRole('button')).toHaveText([
    'Sækja allar (ZIP)',
    'PDF',
    'PDF',
    'PDF',
    'Bæta við korti',
  ])
  // With a card on file adding one is the secondary button, and still the full width.
  const addCard = page.getByRole('button', { name: 'Bæta við korti', exact: true })
  await expect(addCard).toHaveClass(/\bw-full\b/)
  await expect(addCard).toHaveClass(/\bvs-btn-sec\b/)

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

/*
 * Adding a card: Áskrift asks billing for a link, the card page (served under /__dev/pay in
 * local runs) shows Revolut's card field, and the page comes back to Áskrift with a message.
 * The card field is the fake provider's: which card does what is in its own hint
 * (apps/billing/src/fake-gateway.ts).
 */
const GOOD_CARD = '4242 4242 4242 7777'

const consentBox = (page: Page) => page.getByRole('checkbox', { name: /Ég heimila Norduo/ })
const saveButton = (page: Page) => page.getByRole('button', { name: /^Vista kort/ })

async function openCardPage(page: Page) {
  await page.getByRole('button', { name: 'Bæta við korti', exact: true }).click()
  await expect(page).toHaveURL(/\/__dev\/pay\/card\?t=/)
  // The page waits for the provider's card field before it lets anything be saved.
  await expect(saveButton(page)).toBeEnabled()
}

async function fillCard(page: Page, number: string, expiry = '12/45', cvc = '123') {
  await page.getByRole('textbox', { name: 'Kortanúmer', exact: true }).fill(number)
  await page.getByRole('textbox', { name: 'Gildir til', exact: true }).fill(expiry)
  await page.getByRole('textbox', { name: 'CVC', exact: true }).fill(cvc)
}

async function saveCard(page: Page, number: string) {
  await fillCard(page, number)
  await consentBox(page).check()
  await saveButton(page).click()
}

async function backToAskrift(page: Page) {
  await page.getByRole('link', { name: 'Til baka í Vefstjórn', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Áskrift', exact: true })).toBeVisible()
}

test.describe('adding a card', () => {
  test('a first card is saved without taking anything, and Áskrift says so', async ({ page }) => {
    await open(page, 'noCard')
    await openCardPage(page)

    await expect(
      page.getByRole('heading', { name: 'Skrá greiðslukort', exact: true }),
    ).toBeVisible()
    await expect(page.getByText(/Við athugum kortið með 0 kr. færslu./)).toBeVisible()
    // The first card is the primary one: there is nothing to choose.
    await expect(page.getByRole('checkbox', { name: /Nota sem aðalkort/ })).toHaveCount(0)
    await expect(page.getByText(/Prófunarumhverfi/)).toBeVisible()

    await saveCard(page, GOOD_CARD)
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toBeVisible()
    await expect(page.getByText(/Visa •••• 7777 er nú aðalkort./)).toBeVisible()
    await backToAskrift(page)

    await expect(page.getByText(/Kort vistað sem aðalkort./)).toBeVisible()
    const main = region(page, 'Greiðslukort').getByRole('group', { name: 'Aðalkort', exact: true })
    await expect(main).toContainText('Visa')
    await expect(main).toContainText('•••• •••• •••• 7777')
    await expect(region(page, 'Greiðsluleið')).toContainText('Virk')
    await expect(region(page, 'Greiðslukort')).toContainText('Heimild til skuldfærslu skráð')
    // Reloading doesn't say it again.
    await page.reload()
    await expect(region(page, 'Greiðslukort')).toBeVisible()
    await expect(page.getByText(/Kort vistað sem aðalkort./)).toHaveCount(0)
  })

  test('the consent box is required, and the link works once', async ({ page }) => {
    await open(page, 'active')
    await openCardPage(page)
    const address = page.url()

    await fillCard(page, GOOD_CARD)
    await saveButton(page).click()
    await expect(page.getByRole('alert').filter({ hasText: /Hakaðu við heimildina/ })).toBeVisible()
    await expect(consentBox(page)).toBeFocused()
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toHaveCount(0)

    // The terms link opens the current terms.
    const popup = page.waitForEvent('popup')
    await page.getByRole('link', { name: 'skilmálana', exact: true }).click()
    const terms = await popup
    await expect(terms.getByText(/Útgáfa v1/)).toBeVisible()
    await terms.close()

    await consentBox(page).check()
    await saveButton(page).click()
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toBeVisible()

    // Once saved, the same link says so: also what the browser's Back button shows.
    await page.goto(address)
    await expect(
      page.getByRole('heading', { name: 'Þessi hlekkur hefur þegar verið notaður', exact: true }),
    ).toBeVisible()
  })

  test('a made-up link shows nothing about anyone', async ({ page }) => {
    await page.goto('/__dev/pay/card?t=not-a-link')
    await expect(
      page.getByRole('heading', { name: 'Hlekkurinn er ógildur', exact: true }),
    ).toBeVisible()
    await expect(page.getByText(/Prufufyrirtækið/)).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Til baka/ })).toHaveCount(0)
  })

  test('a failed payment is paid at once on the new card', async ({ page }) => {
    await open(page, 'failed1')
    await openCardPage(page)

    await expect(page.getByText(/Ógreidd greiðsla/)).toBeVisible()
    await expect(page.getByText(/≈ 10.000 ISK/)).toBeVisible()
    await expect(saveButton(page)).toHaveText('Vista kort og greiða 500 DKK')

    // Unticking the primary box makes it a backup: nothing is taken and the page says so.
    const primary = page.getByRole('checkbox', { name: /Nota sem aðalkort/ })
    await primary.uncheck()
    await expect(saveButton(page)).toHaveText('Vista kort')
    await expect(page.getByText(/Varakort er ekki rukkað núna./)).toBeVisible()
    await primary.check()
    await expect(saveButton(page)).toHaveText('Vista kort og greiða 500 DKK')

    await saveCard(page, GOOD_CARD)
    await expect(page.getByRole('heading', { name: 'Greitt og vistað', exact: true })).toBeVisible()
    await expect(page.getByText(/500 DKK \(≈ 10.000 ISK\) greitt./)).toBeVisible()
    await backToAskrift(page)

    await expect(page.getByText(/Greiðsla tókst./)).toBeVisible()
    await expect(region(page, 'Greiðsluleið')).toContainText('Virk')
    await expect(region(page, 'Greiðsla sem mistókst')).toHaveCount(0)
  })

  test('a page that says it pays loads again when another try already holds the debt', async ({
    page,
  }) => {
    await open(page, 'failed1')
    await openCardPage(page)
    await expect(saveButton(page)).toHaveText('Vista kort og greiða 500 DKK')

    // Another tab takes the debt after this page was drawn.
    const link = new URL(page.url()).searchParams.get('t')
    const taken = await page.request.post('/__dev/pay/card/start', {
      data: { t: link, consent: true, primary: true, paying: true },
    })
    expect(((await taken.json()) as { charging: boolean }).charging).toBe(true)

    await fillCard(page, GOOD_CARD)
    await consentBox(page).check()
    await saveButton(page).click()

    // Nothing was sent; the page is drawn again with what is true now.
    await expect(page.getByText(/Greiðsla á 500 DKK er þegar í vinnslu/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toHaveCount(0)
  })

  test('a backup card is not charged: the debt stays and Áskrift says so', async ({ page }) => {
    await open(page, 'failed1')
    await openCardPage(page)
    await page.getByRole('checkbox', { name: /Nota sem aðalkort/ }).uncheck()
    await saveCard(page, GOOD_CARD)

    await expect(page.getByRole('heading', { name: 'Varakort vistað', exact: true })).toBeVisible()
    await backToAskrift(page)
    await expect(
      page.getByText(
        /Kort vistað. Ekkert var tekið af því. Ógreidda upphæðin, 500 DKK, stendur enn./,
      ),
    ).toBeVisible()
    await expect(region(page, 'Greiðsluleið')).toContainText('Mistókst 1/3')
  })

  test('a declined card is not kept and the same page takes another', async ({ page }) => {
    await open(page, 'failed1')
    await openCardPage(page)

    await saveCard(page, '4000 0000 0000 0002')
    await expect(
      page.getByRole('alert').filter({ hasText: /Bankinn hafnaði kortinu./ }),
    ).toBeVisible()
    await expect(saveButton(page)).toBeEnabled()

    await fillCard(page, '4000 0000 0000 9995')
    await saveButton(page).click()
    await expect(
      page.getByRole('alert').filter({ hasText: /Ekki er næg heimild á kortinu./ }),
    ).toBeVisible()

    await fillCard(page, GOOD_CARD)
    await saveButton(page).click()
    await expect(page.getByRole('heading', { name: 'Greitt og vistað', exact: true })).toBeVisible()
    await backToAskrift(page)
    await expect(region(page, 'Greiðslukort')).not.toContainText('0002')
    await expect(region(page, 'Greiðslukort')).not.toContainText('9995')
  })

  test("the card field's own errors stay on the field", async ({ page }) => {
    await open(page, 'noCard')
    await openCardPage(page)
    await fillCard(page, '4242 4242 42')
    await consentBox(page).check()
    await saveButton(page).click()
    await expect(page.getByText(/Kortanúmerið er of stutt./)).toBeVisible()
    await expect(page.getByRole('textbox', { name: /Kortanúmer/ })).toBeFocused()
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toHaveCount(0)
  })

  test("a bank's confirmation can be cancelled, then done", async ({ page }) => {
    await open(page, 'noCard')
    await openCardPage(page)
    await fillCard(page, '4000 0000 0000 3220')
    await consentBox(page).check()
    await saveButton(page).click()

    const bank = page.getByRole('dialog', { name: 'Gluggi frá bankanum (3-D Secure)', exact: true })
    await expect(bank).toBeVisible()
    await bank.getByRole('button', { name: 'Hætta við', exact: true }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: /Staðfesting bankans kláraðist ekki./ }),
    ).toBeVisible()

    await saveButton(page).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Staðfesta', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Kort vistað', exact: true })).toBeVisible()
  })

  test('the card field shows a spinner while it loads, and a way to retry if it cannot', async ({
    page,
  }) => {
    await open(page, 'noCard')
    await page.route('**/fake-revolut/widget.js*', (route) => route.abort())
    await page.getByRole('button', { name: 'Bæta við korti', exact: true }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: /Ekki tókst að sækja kortaformið./ }),
    ).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()

    await page.unroute('**/fake-revolut/widget.js*')
    await page.getByRole('button', { name: 'Reyna aftur', exact: true }).click()
    await expect(saveButton(page)).toBeEnabled()
    await expect(page.getByRole('textbox', { name: 'Kortanúmer', exact: true })).toBeVisible()
  })

  test('while the card field loads there is a spinner, not words', async ({ page }) => {
    await open(page, 'noCard')
    // Hold the provider's script back until the test lets it go.
    const held: Route[] = []
    await page.route('**/fake-revolut/widget.js*', (route) => {
      held.push(route)
      return Promise.resolve()
    })
    await page.getByRole('button', { name: 'Bæta við korti', exact: true }).click()

    const loading = page.getByRole('status').filter({ hasText: /Hleður kortaformi…/ })
    await expect(loading.locator('.spin')).toBeVisible()
    // The words are there for screen readers; nothing shows them.
    const words = await loading.getByText(/Hleður kortaformi…/).boundingBox()
    expect(words?.width).toBeLessThanOrEqual(1)
    await expect(saveButton(page)).toBeDisabled()

    await expect.poll(() => held.length).toBe(1)
    await Promise.all(held.map((route) => route.continue()))
    await expect(saveButton(page)).toBeEnabled()
    await expect(loading).toHaveCount(0)
  })

  test('the card page fits a phone', async ({ page }) => {
    await open(page, 'failed1')
    await page.setViewportSize({ width: 360, height: 800 })
    await openCardPage(page)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBe(0)
    for (const target of [saveButton(page), consentBox(page)]) {
      const box = await target.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(20)
    }
  })

  test('an editor has no card link to ask for', async ({ page }) => {
    seedBilling(STATE, 'active')
    await page.goto('/vefstjorn')
    const returnTo = new URL('/vefstjorn/subscription', page.url()).toString()
    const res = await page.request.post('/api/cms/admin/subscription/card-link', {
      data: { returnTo },
      headers: { 'x-dev-user': SEED_EDITOR },
    })
    expect(res.status()).toBe(403)
    // Nor can anyone make the page send them somewhere else afterwards.
    const elsewhere = await page.request.post('/api/cms/admin/subscription/card-link', {
      data: { returnTo: 'https://evil.example/vefstjorn/subscription' },
    })
    expect(elsewhere.status()).toBe(400)
  })
})

/* Invoices as files: each row's PDF, all of them as a ZIP, and the receipt email's link. */
test.describe('invoices as files', () => {
  const FILES = '/api/cms/admin/subscription/invoices'
  const history = (page: Page) => region(page, 'Greiðslusaga')
  const pdfButtons = (page: Page) =>
    history(page).getByRole('button', { name: /^Sækja PDF af reikningi/ })
  const zipButton = (page: Page) =>
    history(page).getByRole('button', { name: 'Sækja allar (ZIP)', exact: true })

  /** The number on the newest invoice's button. */
  async function newest(page: Page) {
    const label = await pdfButtons(page).first().getAttribute('aria-label')
    const number = /\d{4}-\d{4}/.exec(label ?? '')?.[0]
    if (!number) throw new Error('no invoice listed')
    return number
  }

  async function downloaded(page: Page, press: () => Promise<unknown>) {
    const [download] = await Promise.all([page.waitForEvent('download'), press()])
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) }
  }

  /**
   * The files of a ZIP stored without compression, each checked against its checksum. CI's
   * Playwright image has no `unzip`.
   */
  function zipFiles(zip: Buffer) {
    const end = zip.length - 22
    let at = zip.readUInt32LE(end + 16)
    return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
      const nameLength = zip.readUInt16LE(at + 28)
      const name = zip.subarray(at + 46, at + 46 + nameLength).toString()
      const local = zip.readUInt32LE(at + 42)
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const bytes = zip.subarray(start, start + zip.readUInt32LE(at + 20))
      expect(crc32(bytes), name).toBe(zip.readUInt32LE(at + 16))
      at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
      return { name, bytes }
    })
  }

  test('an invoice downloads as a PDF, and all of them as a ZIP', async ({ page }) => {
    await open(page, 'active')
    await expect(pdfButtons(page)).toHaveCount(3)
    const number = await newest(page)

    const pdf = await downloaded(page, () => pdfButtons(page).first().click())
    expect(pdf.name).toBe(`reikningur-${number}.pdf`)
    expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-')

    const zip = await downloaded(page, () => zipButton(page).click())
    expect(zip.name).toBe('reikningar-norduo.zip')
    const files = zipFiles(zip.bytes)
    expect(files).toHaveLength(3)
    expect(files.find((file) => file.name === pdf.name)?.bytes).toEqual(pdf.bytes)
    await expect(history(page).getByRole('alert')).toHaveCount(0)
  })

  test('the receipt’s link downloads its invoice, once', async ({ page }) => {
    await open(page, 'active')
    const number = await newest(page)

    const pdf = await downloaded(page, () => page.goto(`/vefstjorn/subscription?invoice=${number}`))
    expect(pdf.name).toBe(`reikningur-${number}.pdf`)
    await expect(page).toHaveURL(/\/vefstjorn\/subscription$/)
  })

  test('a failed download says so, and only an administrator is served', async ({ page }) => {
    await open(page, 'active')
    const number = await newest(page)
    for (const path of [`${FILES}/${number}`, `${FILES}.zip`]) {
      const res = await page.request.get(path, { headers: { 'x-dev-user': SEED_EDITOR } })
      expect(res.status()).toBe(403)
    }
    expect((await page.request.get(`${FILES}/1999-0001`)).status()).toBe(404)

    await page.route(`**${FILES}.zip`, (route) =>
      route.fulfill({ status: 502, json: { error: 'billingUnavailable' } }),
    )
    await zipButton(page).click()
    await expect(history(page).getByRole('alert')).toHaveText(
      'Ekki tókst að sækja skjalið. Reyndu aftur.',
    )
    await expect(zipButton(page)).toBeEnabled()
  })

  test('a long history shows twelve rows, then the older ones', async ({ page }) => {
    // More months than the seed has: the newest row over again, under numbers of their own.
    await page.route('**/api/cms/admin/subscription', async (route) => {
      const response = await route.fetch()
      const view = (await response.json()) as SubscriptionView
      const rows = Array.from({ length: 31 }, (_, i) => ({
        ...view.history[0],
        number: `2030-${String(31 - i).padStart(4, '0')}`,
      }))
      await route.fulfill({ response, json: { ...view, history: rows } })
    })
    await open(page, 'active')

    await expect(pdfButtons(page)).toHaveCount(12)
    await expect(history(page)).toContainText('Sýni 12 af 31. ZIP inniheldur alla reikninga.')
    const older = history(page).getByRole('button', { name: 'Sýna eldri', exact: true })
    await older.click()
    await expect(pdfButtons(page)).toHaveCount(24)
    await older.click()
    await expect(pdfButtons(page)).toHaveCount(31)
    await expect(older).toHaveCount(0)
  })
})
