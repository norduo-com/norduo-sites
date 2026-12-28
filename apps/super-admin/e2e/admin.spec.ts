/* The built super admin in front of billing, with invented clients (scripts/serve.ts). */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, type Page, test as base } from '@playwright/test'

import { ACCESS_HEADER, TOKEN_FILE } from './token'

const test = base.extend<{ signedIn: boolean }>({
  signedIn: [true, { option: true }],
  context: async ({ context, signedIn }, provide) => {
    if (signedIn) {
      const token = await readFile(join(import.meta.dirname, '..', TOKEN_FILE), 'utf8')
      await context.setExtraHTTPHeaders({ [ACCESS_HEADER]: token })
    }
    await provide(context)
  },
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const text = (page: Page, value: string) => page.getByText(value, { exact: true })
const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const search = (page: Page) => page.getByRole('searchbox', { name: 'Leita', exact: true })

/** A client's page, by way of the list: ids are the seed's business. */
async function open(page: Page, name: string) {
  await page.goto('/')
  await search(page).fill(name)
  await link(page, name).click()
  await expect(title(page, name)).toBeVisible()
}

const tab = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Síður viðskiptavinar', exact: true })
    .getByRole('link', { name, exact: true })

test.describe('overview', () => {
  test('shows the totals and opens the attention list', async ({ page }) => {
    await page.goto('/')
    await expect(title(page, 'Yfirlit')).toBeVisible()
    await expect(title(page, 'Mánaðartekjur (MRR)')).toBeVisible()

    const list = page.getByRole('list', { name: 'Þarfnast athygli', exact: true })
    await expect(list).toBeHidden()
    await page.getByRole('button', { name: /þarfnast athygli/ }).click()
    // One of each thing that can need attention.
    for (const problem of [
      'Gulrót ehf. · Vefnum lokað',
      'Rófa slf. · Greiðsla mistókst (1 af 3)',
      'Paprika slf. · Vantar kort',
      'Sellerí ehf. · Kort rennur út',
    ]) {
      await expect(list.getByText(problem, { exact: true })).toBeVisible()
    }
    await list.getByRole('link', { name: 'Opna → Paprika slf.', exact: true }).click()
    await expect(title(page, 'Paprika slf.')).toBeVisible()
  })

  test('searches and filters the client list', async ({ page }) => {
    await page.goto('/')
    const table = page.getByRole('table')

    await search(page).fill('paprika')
    await expect(table.getByRole('row')).toHaveCount(2)

    await search(page).fill('ekkert slíkt')
    await expect(page.getByRole('status')).toContainText('Ekkert fannst fyrir „ekkert slíkt“.')
    await button(page, 'Hreinsa leit og síu').click()

    await page
      .getByRole('combobox', { name: 'Staða', exact: true })
      .selectOption({ label: 'Pásuð' })
    await expect(table.getByRole('row')).toHaveCount(2)
    await expect(link(page, 'Agúrka ehf.')).toBeVisible()
  })

  test('pages the list and remembers the page size', async ({ page }) => {
    await page.goto('/')
    const size = page.getByRole('combobox', { name: 'Raðir á síðu', exact: true })
    await expect(text(page, '1–25 af 32')).toBeVisible()
    await button(page, 'Næsta →').click()
    await expect(text(page, '26–32 af 32')).toBeVisible()

    await size.selectOption('50')
    await expect(text(page, '1–32 af 32')).toBeVisible()
    await page.reload()
    await expect(size).toHaveValue('50')
  })

  test('says so when there are no clients', async ({ page }) => {
    await page.route('**/api/overview', (route) =>
      route.fulfill({
        json: {
          mrrOre: 0,
          activeClients: 0,
          year: 2027,
          subscriptionIncomeOre: 0,
          turnoverOre: 0,
          yearlyLimitOre: 5_000_000,
          attention: [],
          clients: [],
        },
      }),
    )
    await page.goto('/')
    await expect(text(page, 'Enginn viðskiptavinur enn.')).toBeVisible()
    await expect(text(page, 'Engir viðskiptavinir enn')).toBeVisible()
  })

  test('offers another try when the data does not load', async ({ page }) => {
    let fail = true
    await page.route('**/api/overview', (route) =>
      fail ? route.fulfill({ status: 500 }) : route.continue(),
    )
    await page.goto('/')
    await expect(title(page, 'Ekki tókst að sækja gögnin')).toBeVisible()
    fail = false
    await button(page, 'Reyna aftur').click()
    await expect(page.getByRole('table')).toBeVisible()
  })
})

test.describe('client page', () => {
  test('shows cards, consents, the pending plan, discounts and credits', async ({ page }) => {
    await open(page, 'Tómatur ehf.')
    for (const value of ['Visa •••• 1111', 'Mastercard •••• 4444', 'Prufuafsláttur']) {
      await expect(text(page, value).first()).toBeVisible()
    }
    await expect(text(page, 'Skiptir um greiðsluleið við næstu greiðslu')).toBeVisible()
    await expect(text(page, 'Inneign vegna prufu').first()).toBeVisible()
    await expect(title(page, 'Heimildir til skuldfærslu')).toBeVisible()
    await expect(page.getByText(/samþykkt .* af stjornandi\.tomatur/)).toBeVisible()
  })

  test('shows who cancelled and why', async ({ page }) => {
    await open(page, 'Laukur ehf.')
    const box = page.getByRole('region', { name: 'Uppsögn', exact: true })
    await expect(box).toContainText('Annað')
    await expect(box).toContainText('Við hættum rekstri um áramótin.')
  })

  test('explains a lock', async ({ page }) => {
    await open(page, 'Gulrót ehf.')
    await expect(text(page, 'Lokað vegna ógreiðslu')).toBeVisible()
    await expect(title(page, 'Innheimta')).toBeVisible()

    await open(page, 'Næpa hf.')
    await expect(page.getByText(/aðeins Norduo opnar vefinn\./)).toBeVisible()
  })

  test('shows the end, not a way back, once a locked subscription has ended', async ({ page }) => {
    // Billing's own answer for a locked client, with the end of its subscription now past.
    await page.route('**/api/clients/*', async (route) => {
      const response = await route.fetch()
      const client = (await response.json()) as Record<string, unknown>
      await route.fulfill({
        response,
        json: {
          ...client,
          endedOn: '2026-11-30',
          contentKeptUntil: '2028-11-30',
          payment: null,
          dunning: null,
          attention: [],
        },
      })
    })
    await open(page, 'Gulrót ehf.')
    await expect(text(page, 'Lokaður')).toBeVisible()
    await expect(page.getByText(/ · lauk 30\. nóv\. 2026$/)).toBeVisible()
    await expect(
      text(page, 'Vefurinn er lokaður. Efnið er geymt til 30. nóvember 2028'),
    ).toBeVisible()
    await expect(page.getByText(/opnast sjálfkrafa þegar greitt er/)).toBeHidden()
  })

  test('shows users, invoices and the log in their own tabs', async ({ page }) => {
    await open(page, 'Tómatur ehf.')

    await tab(page, 'Notendur (3)').click()
    await expect(
      page.getByRole('cell', { name: 'ritstjori.tomatur@example.com', exact: true }),
    ).toBeVisible()
    await expect(text(page, 'Boð úti')).toBeVisible()
    await expect(text(page, 'Boð útrunnið')).toBeVisible()

    await tab(page, 'Reikningar (5)').click()
    await expect(page.getByText(/^Kreditreikningur á /)).toBeVisible()

    await tab(page, 'Saga').click()
    await expect(text(page, 'Sýni 20 af 25')).toBeVisible()
    await button(page, 'Sýna eldri').click()
    await expect(page.getByRole('list').getByRole('listitem')).toHaveCount(25)
    await expect(button(page, 'Sýna eldri')).toBeHidden()

    // The tab is in the address.
    await page.reload()
    await expect(tab(page, 'Saga')).toHaveAttribute('aria-current', 'page')
  })

  test('shows the designed empty states', async ({ page }) => {
    await open(page, 'Paprika slf.')
    await expect(text(page, 'Ekkert kort skráð')).toBeVisible()
    await tab(page, 'Reikningar (0)').click()
    await expect(text(page, 'Engir reikningar enn.')).toBeVisible()
    await tab(page, 'Saga').click()
    await expect(text(page, 'Ekkert skráð enn.')).toBeVisible()
  })

  test('says so for a client that does not exist', async ({ page }) => {
    await page.goto('/vidskiptavinir/999')
    await expect(title(page, 'Viðskiptavinurinn fannst ekki')).toBeVisible()
    await link(page, 'Til baka í yfirlit').click()
    await expect(title(page, 'Yfirlit')).toBeVisible()
  })

  test('fits the screen', async ({ page }) => {
    for (const path of [
      '/',
      '/vidskiptavinir/1',
      '/vidskiptavinir/1/notendur',
      '/vidskiptavinir/1/reikningar',
    ]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        path,
      ).toBe(0)
    }
  })
})

test.describe('the client’s users', () => {
  test('invites, resends, changes a role and withdraws, saying so only once done', async ({
    page,
  }, { project, retry }) => {
    // The projects share one server, so each changes a client of its own.
    const n = project.name === 'mobile' ? '02' : '01'
    const email = `nyr.${project.name}.${String(retry)}@example.com`
    const admin = `stjornandi.baun-${n}@example.com`
    await open(page, `Baun ${n} ehf.`)
    await tab(page, `Notendur (${String(1 + retry)})`).click()

    const dialog = page.getByRole('dialog')
    const toast = page.getByRole('status').filter({ hasText: /\S/ })
    const row = (address: string) => page.getByRole('row').filter({ hasText: address })
    const action = (name: string, address: string) => button(page, `${name}: ${address}`)

    // The only administrator stays.
    await action('Fjarlægja', admin).click()
    await button(dialog.page(), 'Fjarlægja').click()
    await expect(dialog.getByRole('alert')).toContainText('Þetta er eini stjórnandinn.')
    await button(page, 'Hætta við').click()
    await expect(dialog).toBeHidden()

    const invite = async () => {
      await button(page, '+ Bjóða notanda').click()
      await dialog.getByRole('textbox', { name: 'Netfang', exact: true }).fill(email)
      await dialog.getByRole('textbox', { name: 'Nafn (valfrjálst)', exact: true }).fill('Nýliði')
      await button(page, 'Senda boð').click()
    }
    await invite()
    await expect(toast).toHaveText(`Boð sent á ${email}`)
    await expect(row(email)).toContainText('Boð úti')
    await expect(row(email)).toContainText('Ritstjóri')

    await invite()
    await expect(dialog.getByRole('alert')).toHaveText('Netfangið er þegar á listanum.')
    await button(page, 'Hætta við').click()

    await action('Senda aftur', email).click()
    await expect(toast).toHaveText(`Nýtt boð sent á ${email}`)

    await action('Breyta hlutverki', email).click()
    await dialog
      .getByRole('combobox', { name: 'Hlutverk', exact: true })
      .selectOption({ label: 'Stjórnandi' })
    await button(page, 'Vista').click()
    await expect(toast).toHaveText('Hlutverkinu var breytt')
    await expect(row(email)).toContainText('Stjórnandi')

    await action('Afturkalla', email).click()
    await button(page, 'Afturkalla boðið').click()
    await expect(toast).toHaveText(`${email} hefur ekki lengur aðgang`)
    await expect(row(email)).toHaveCount(0)
  })
})

test.describe('without a sign-in', () => {
  test.use({ signedIn: false })

  test('shows no data, only the way back to signing in', async ({ page }) => {
    for (const path of ['/', '/vidskiptavinir/1']) {
      await page.goto(path)
      const dialog = page.getByRole('alertdialog')
      await expect(dialog).toContainText('Innskráningin er útrunnin')
      await expect(
        dialog.getByRole('button', { name: 'Skrá inn aftur', exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('table')).toBeHidden()
      await expect(text(page, 'Tómatur ehf.')).toBeHidden()
    }
  })

  test('billing refuses the data itself', async ({ request }) => {
    for (const path of ['/api/me', '/api/overview', '/api/clients/1', '/api/clients/1/log']) {
      const forged = await request.get(path, {
        headers: { [ACCESS_HEADER]: 'not.a.token' },
      })
      expect(forged.status(), path).toBe(401)
      expect((await request.get(path)).status(), path).toBe(401)
    }
  })

  test('refuses a change without a sign-in, or sent from another website', async ({
    request,
    baseURL,
  }) => {
    const path = '/api/clients/1/users'
    const data = { email: 'nyr@example.com', name: null, role: 'admin' }
    const origin = String(baseURL)
    const forged = { [ACCESS_HEADER]: 'not.a.token', origin }

    expect((await request.post(path, { data, headers: forged })).status()).toBe(401)
    expect((await request.post(path, { data, headers: { origin } })).status()).toBe(401)
    const elsewhere = { ...forged, origin: 'https://elsewhere.example.com' }
    expect((await request.post(path, { data, headers: elsewhere })).status()).toBe(403)
    // No Origin at all says nothing about where it came from.
    expect((await request.post(path, { data })).status()).toBe(403)
  })
})
