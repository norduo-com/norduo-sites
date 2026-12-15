import { expect, test } from '@playwright/test'

import { adminMenu } from './admin-menu'

// Two tests edit the same home page, so the file runs one test at a time.
test.describe.configure({ mode: 'serial' })

test('Síður og textar lists the pages and the footer', async ({ page, isMobile }) => {
  await page.goto('/vefstjorn')
  const nav = await adminMenu(page, isMobile)
  await expect(nav.getByRole('link', { name: 'Fótur', exact: true })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Síður og textar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Síður og textar', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Forsíða/ })).toBeVisible()
  await page.getByRole('link', { name: 'Fótur', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Fótur', exact: true })).toBeVisible()
})

// The seeded blocks of the home page (seed/fixtures/pages/home.json). They sit before the tests
// below that empty the page, and run once: the project sharing the page edits it afterwards.
test.describe('the seeded home page', () => {
  test.skip(({ isMobile }) => isMobile, 'the desktop project edits the page afterwards')

  test('lists the services and projects marked for the home page', async ({ page }) => {
    await page.goto('/')
    const services = page.getByRole('region', { name: 'Allt fyrir lóðina', exact: true })
    await expect(services.getByRole('heading', { name: 'Hellulögn', exact: true })).toBeVisible()
    await expect(services.getByRole('heading', { name: 'Hleðsla', exact: true })).toBeVisible()
    // "Sýna á forsíðu" is off for the crane truck.
    await expect(services.getByRole('heading', { name: 'Kranabíll', exact: true })).toHaveCount(0)
    // Services have no slug of their own, so the link names the document.
    await expect(services.getByRole('link', { name: /Hellulögn/ })).toHaveAttribute(
      'href',
      /^\/thjonusta#.+/,
    )

    const projects = page.getByRole('region', { name: 'Nýleg verkefni', exact: true })
    const card = projects.getByRole('link', { name: /Prufugarður í Garðabæ/ })
    await expect(card).toHaveAttribute('href', /^\/verkefni\/.+/)
    await expect(card).toContainText('3 myndir')
    await expect(card).toContainText('Hellulögn · Hleðsla')
    // The draft is not published, and the other project is not marked for the home page.
    await expect(projects.getByText('Prufuhleðsla í Kópavogi', { exact: true })).toHaveCount(0)
  })

  test('shows the crane box, the steps and a review from the blocks', async ({ page }) => {
    await page.goto('/')
    const feature = page.locator('[data-block="feature"]')
    await expect(feature.getByRole('heading', { name: /Við komum efninu/ })).toBeVisible()
    await expect(feature.getByRole('listitem')).toHaveText(['Grjót', 'Hellur', 'Jarðvegur'])
    await expect(feature.getByRole('listitem').locator('svg')).toHaveCount(3)
    await expect(feature.getByRole('link', { name: 'Bóka kranabíl', exact: true })).toHaveAttribute(
      'href',
      '/#tilbod',
    )
    await expect(feature.getByRole('link', { name: '555 0000', exact: true })).toHaveAttribute(
      'href',
      'tel:+3545550000',
    )
    await expect(page.locator('[data-block="steps"] h3')).toHaveText([
      'Skoðun',
      'Tilboð',
      'Framkvæmd',
      'Afhending',
    ])
    await expect(page.getByText('„Prufuumsögn um vel unnið verk.“', { exact: true })).toBeVisible()
    await expect(page.locator('#tilbod')).toHaveAttribute('data-block', 'quoteForm')
  })

  test('links in blocks go to the English pages under /en', async ({ page }) => {
    await page.goto('/en')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('[data-block="intro"] a')).toHaveAttribute('href', '/en/about')
    await expect(page.locator('[data-block="servicesCarousel"] .scard').first()).toHaveAttribute(
      'href',
      /^\/en\/services#/,
    )
  })

  // The line shows from 1101px; below that the steps wrap and it is hidden.
  for (const width of [1101, 1440, 1920]) {
    test(`the line through the steps ends in the last circle at ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      const steps = page.locator('[data-block="steps"] .steps')
      // How far the line's ends are from the centres of the first and last circles.
      const misses = () =>
        steps.evaluate((el) => {
          const rail = el.querySelector('.rail')?.getBoundingClientRect()
          const circles = [...el.querySelectorAll('.step .ico')].map((c) =>
            c.getBoundingClientRect(),
          )
          const centre = (c?: DOMRect) => (c ? c.left + c.width / 2 : 0)
          return {
            start: Math.abs((rail?.left ?? 0) - centre(circles[0])),
            end: Math.abs((rail?.right ?? 0) - centre(circles.at(-1))),
          }
        })
      const asSeeded = await misses()
      expect(asSeeded.start).toBeLessThan(1)
      expect(asSeeded.end).toBeLessThan(1)

      // Editors choose how many steps there are, so try one fewer.
      await steps.evaluate((el) => {
        const all = el.querySelectorAll('.step')
        all[all.length - 1]?.remove()
        ;(el as HTMLElement).style.setProperty('--n', String(all.length - 1))
      })
      const fewer = await misses()
      expect(fewer.start).toBeLessThan(1)
      expect(fewer.end).toBeLessThan(1)
    })
  }
})

test('the home page header and SEO save and go straight to the public <head>', async ({
  page,
}, testInfo) => {
  // Both projects would edit the same page at once.
  test.skip(testInfo.project.name !== 'desktop', 'edits the shared home page')
  const id = crypto.randomUUID().slice(0, 8)
  const seoTitle = `Berghald – garðar ${id}`
  const lead = `Við sjáum um lóðina frá upphafi til enda ${id}.`

  await page.goto('/vefstjorn/pages')
  await page.getByRole('link', { name: /Forsíða/ }).click()
  await page.getByRole('textbox', { name: 'Heiti', exact: true }).first().fill('Forsíða')
  // The header comes first; blocks below it may have fields with the same labels.
  await page.getByLabel('Fyrirsögn').first().fill('Við mótum lóðina þína')
  await page.getByLabel('Inngangstexti').first().fill(lead)
  await page.getByRole('textbox', { name: 'Titill', exact: true }).fill(seoTitle)
  await page.getByRole('textbox', { name: 'Lýsing', exact: true }).fill('')

  // The Google preview shows the title, and the lead stands in for the empty description.
  const preview = page.getByRole('group', { name: 'Forskoðun á Google', exact: true })
  await expect(preview).toContainText(seoTitle)
  await expect(preview).toContainText(lead)
  await expect(preview).toContainText('berghald.is')

  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  await page.goto('/')
  await expect(page).toHaveTitle(seoTitle)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', lead)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', seoTitle)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Við mótum lóðina þína')
  await expect(page.getByText(lead, { exact: true })).toBeVisible()
})

test('home page blocks are added, reordered and removed, and the public page follows', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'edits the shared home page')
  const id = crypto.randomUUID().slice(0, 8)
  const textHeading = `Um garðana ${id}`
  const formHeading = `Fáðu tilboð ${id}`
  const secondHeading = `Hleðslur ${id}`
  const save = async () => {
    await page.getByRole('button', { name: 'Vista', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Vistað')
  }
  const addBlock = async (type: string) => {
    await page
      .getByRole('combobox', { name: 'Tegund hluta', exact: true })
      .selectOption({ label: type })
    await page.getByRole('button', { name: 'Bæta við hluta', exact: true }).click()
  }

  await page.goto('/vefstjorn/pages/home')
  await page.getByRole('textbox', { name: 'Heiti', exact: true }).first().fill('Forsíða')
  // Start from an empty body.
  const removeButtons = page.getByRole('button', { name: /^Fjarlægja: / })
  await expect(page.getByRole('button', { name: 'Bæta við hluta', exact: true })).toBeVisible()
  while ((await removeButtons.count()) > 0) await removeButtons.first().click()
  await expect(page.getByText('Engir hlutar á síðunni enn.', { exact: true })).toBeVisible()

  await addBlock('Texti')
  const text = page.getByRole('region', { name: '1. Texti', exact: true })
  await text.getByLabel('Fyrirsögn').fill(textHeading)
  await text
    .getByRole('textbox', { name: 'Texti', exact: true })
    .fill('Við hönnum og byggjum garða.')
  await addBlock('Tilboðsform')
  await page
    .getByRole('region', { name: '2. Tilboðsform', exact: true })
    .getByLabel('Fyrirsögn')
    .fill(formHeading)

  // The form moves above the text; focus stays on the moved block and the text keeps its content.
  await page.getByRole('button', { name: 'Færa upp: 2. Tilboðsform', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Færa niður: 1. Tilboðsform', exact: true }),
  ).toBeFocused()
  const moved = page.getByRole('region', { name: '2. Texti', exact: true })
  await expect(moved.getByLabel('Fyrirsögn')).toHaveValue(textHeading)
  await expect(moved.getByRole('textbox', { name: 'Texti', exact: true })).toHaveText(
    'Við hönnum og byggjum garða.',
  )
  await save()

  await page.goto('/')
  const headings = page.locator('[data-block] h2')
  await expect(headings).toHaveText([formHeading, textHeading])
  await expect(page.getByText('Við hönnum og byggjum garða.', { exact: true })).toBeVisible()

  // Blocks loaded from D1 keep their own rich text when moved, not just new ones.
  await page.goto('/vefstjorn/pages/home')
  await addBlock('Texti')
  const second = page.getByRole('region', { name: '3. Texti', exact: true })
  await second.getByLabel('Fyrirsögn').fill(secondHeading)
  await second
    .getByRole('textbox', { name: 'Texti', exact: true })
    .fill('Við hlöðum veggi úr grjóti.')
  await save()
  await page.reload()
  await page.getByRole('button', { name: 'Færa upp: 3. Texti', exact: true }).click()
  const body = (n: number) =>
    page
      .getByRole('region', { name: `${String(n)}. Texti`, exact: true })
      .getByRole('textbox', { name: 'Texti', exact: true })
  await expect(body(2)).toHaveText('Við hlöðum veggi úr grjóti.')
  await expect(body(3)).toHaveText('Við hönnum og byggjum garða.')
  await save()

  await page.goto('/')
  await expect(headings).toHaveText([formHeading, secondHeading, textHeading])

  await page.goto('/vefstjorn/pages/home')
  await page.getByRole('button', { name: 'Fjarlægja: 3. Texti', exact: true }).click()
  await page.getByRole('button', { name: 'Fjarlægja: 2. Texti', exact: true }).click()
  await expect(page.getByRole('region', { name: /Texti$/ })).toHaveCount(0)
  await save()

  await page.goto('/')
  await expect(headings).toHaveText([formHeading])

  // Removing the last block saves an empty page body.
  await page.goto('/vefstjorn/pages/home')
  await page.getByRole('button', { name: 'Fjarlægja: 1. Tilboðsform', exact: true }).click()
  await save()
  await page.reload()
  await expect(page.getByText('Engir hlutar á síðunni enn.', { exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.locator('[data-block]')).toHaveCount(0)
})
