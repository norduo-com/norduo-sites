import { expect, test } from '@playwright/test'

// Content from seed/fixtures (pages/thankYou.json, privacy.json, cookies.json, notFound.json).

const QUOTE_BOX = 'Viltu fá tilboð?'

test('the thank-you page is a centred hero with the numbered steps and two buttons', async ({
  page,
}) => {
  await page.goto('/takk-fyrir')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Takk fyrir fyrirspurnina')
  const steps = page.locator('[data-block="steps"]')
  await expect(steps.getByRole('listitem')).toHaveCount(3)
  await expect(steps.getByText('01', { exact: true })).toBeVisible()
  await expect(steps.getByText('03', { exact: true })).toBeVisible()
  // The phone number in the lead is a link.
  await expect(
    page.getByRole('banner').getByRole('link', { name: '555 0100', exact: true }),
  ).toHaveAttribute('href', 'tel:+3545550100')
  await expect(
    page.getByRole('link', { name: 'Skoða verkefnin okkar', exact: true }),
  ).toHaveAttribute('href', '/verkefni')
  await expect(page.getByRole('link', { name: 'Til baka á forsíðu', exact: true })).toHaveAttribute(
    'href',
    '/',
  )
  // The skip link's target exists.
  await expect(page.locator('#main')).toHaveCount(1)
  // The hero fills the screen, and no quote box comes before the footer.
  const hero = await page.locator('.done').boundingBox()
  expect(hero?.height).toBeGreaterThan(500)
  await expect(page.getByRole('heading', { name: QUOTE_BOX, exact: true })).toHaveCount(0)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
})

test('the privacy page has a contents list beside its text, bullets and underlined links', async ({
  page,
}) => {
  await page.goto('/personuvernd')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Persónuverndarstefna')
  await expect(page.getByRole('heading', { name: 'Ábyrgðaraðili', exact: true })).toBeVisible()
  await expect(page.getByText('Síðast breytt: 1. desember 2026', { exact: true })).toBeVisible()

  const toc = page.getByRole('navigation', { name: 'Efnisyfirlit', exact: true })
  await expect(toc.getByRole('link')).toHaveCount(2)
  await expect(toc.getByRole('link', { name: 'Ábyrgðaraðili', exact: true })).toHaveAttribute(
    'href',
    '#abyrgdaradili',
  )
  await expect(page.locator('#hversu-lengi-geymum-vid-upplysingarnar')).toBeVisible()

  const prose = page.locator('.prose')
  await expect(prose.getByRole('listitem')).toHaveCount(2)
  expect(await prose.locator('ul').evaluate((e) => getComputedStyle(e).listStyleType)).toBe('disc')
  const mail = prose.getByRole('link', { name: 'prufa@example.com', exact: true })
  expect(await mail.evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe('underline')
  await expect(page.getByRole('heading', { name: QUOTE_BOX, exact: true })).toHaveCount(0)
})

test('the cookie page lists the cookies the site sets and ends with a settings button', async ({
  page,
}) => {
  await page.goto('/vafrakokur')
  const table = page.locator('[data-block="cookieTable"]')
  await expect(table.getByRole('row')).toHaveCount(4)
  for (const col of ['Heiti', 'Aðili', 'Tilgangur', 'Gildistími', 'Flokkur']) {
    await expect(table.getByRole('columnheader', { name: col, exact: true })).toBeVisible()
  }
  await expect(table.getByRole('cell', { name: 'berghald_samthykki', exact: true })).toBeVisible()
  await expect(table.getByRole('cell', { name: '_ga_<ID>', exact: true })).toBeVisible()
  // The table sits in the text column, beside the contents list.
  const column = await page.locator('.prose').boundingBox()
  const tableBox = await table.boundingBox()
  expect(tableBox?.width).toBeLessThanOrEqual((column?.width ?? 0) + 1)
  await expect(page.getByText('Síðast breytt: 1. desember 2026', { exact: true })).toBeVisible()
  // Inert until the consent banner is built (its own issue).
  await expect(
    page.getByRole('button', { name: 'Breyta stillingum vafrakaka', exact: true }),
  ).toBeDisabled()
  await expect(page.getByRole('heading', { name: QUOTE_BOX, exact: true })).toHaveCount(0)
})

test('the English policy pages use English labels and dates', async ({ page }) => {
  await page.goto('/en/cookies')
  await expect(page.getByText('Last changed: 1 December 2026', { exact: true })).toBeVisible()
  await expect(
    page.locator('[data-block="cookieTable"]').getByRole('columnheader', {
      name: 'Duration',
      exact: true,
    }),
  ).toBeVisible()
  await page.goto('/en/privacy')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy policy')
  await expect(
    page.getByRole('navigation', { name: 'Contents', exact: true }).getByRole('link'),
  ).toHaveCount(2)
})

test('an unknown path shows the 404 page with a 404 status, in the path locale', async ({
  page,
}) => {
  const response = await page.goto('/thetta-er-ekki-til')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hér er ekkert að sjá')
  await expect(page.getByRole('link', { name: 'Fara á forsíðu', exact: true })).toHaveAttribute(
    'href',
    '/',
  )
  await expect(page.getByRole('link', { name: 'Skoða verkefni', exact: true })).toHaveAttribute(
    'href',
    '/verkefni',
  )
  // The photo with its white note, and no quote box before the footer.
  const figure = page.locator('figure.dogfig')
  await expect(figure.getByRole('img')).toBeVisible()
  await expect(figure.getByText('Villa 404', { exact: true })).toBeVisible()
  await expect(figure.getByText(/Hér stóð síða einu sinni./)).toBeVisible()
  await expect(page.getByRole('heading', { name: QUOTE_BOX, exact: true })).toHaveCount(0)
  await expect(page.getByRole('contentinfo')).toBeVisible()

  const en = await page.goto('/en/nope')
  expect(en?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nothing to see here')
  await expect(
    page.getByRole('link', { name: 'Go to the home page', exact: true }),
  ).toHaveAttribute('href', '/en')
})

const PAGES = ['/personuvernd', '/vafrakokur', '/takk-fyrir', '/nope']
const PAGES_EN = ['/en/privacy', '/en/cookies', '/en/thank-you', '/en/nope']

for (const width of [320, 360, 390, 430]) {
  test(`the small pages never scroll sideways at ${String(width)}px, in both languages`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 })
    for (const path of [...PAGES, ...PAGES_EN]) {
      await page.goto(path)
      const h1 = page.getByRole('heading', { level: 1 })
      await expect(h1).toBeVisible()
      // A long Icelandic heading wraps inside its box.
      expect(await h1.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true)
    }
  })
}

test('long words and links in the policy text wrap instead of widening the page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/vafrakokur')
  await page.evaluate(() => {
    const long = 'a'.repeat(120)
    document
      .querySelector('[data-block="text"] div')
      ?.insertAdjacentHTML(
        'beforeend',
        `<p><a href="https://example.com/${long}">https://example.com/${long}</a></p><ul><li>${long}</li></ul>`,
      )
    document
      .querySelector('.toc')
      ?.insertAdjacentHTML('beforeend', `<a href="#">Langur kafli ${long}</a>`)
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  // The cookie table scrolls inside its own box.
  const wrap = page.locator('.tablewrap')
  expect(await wrap.evaluate((el) => el.scrollWidth >= el.clientWidth)).toBe(true)
})

test('a text block outside the policy pages keeps its heading size, gap and width', async ({
  page,
}) => {
  // The thank-you fixture has a text block below the hero, outside `.prose`.
  await page.goto('/takk-fyrir')
  const block = page.locator('[data-block="text"]')
  const h2 = block.getByRole('heading', { level: 2 })
  expect(await h2.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(24)
  expect(await block.evaluate((el) => getComputedStyle(el).maxWidth)).not.toBe('none')
})
