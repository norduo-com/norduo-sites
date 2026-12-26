import { expect, type Locator, type Page, test } from '@playwright/test'

// Birting, the card with Drög/Birt, Forskoða, Vista and Eyða. These tests set their own widths.
test.skip(({ isMobile }) => isMobile, 'sets its own window sizes')

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

const LAPTOP = { width: 1440, height: 900 }
const TABLET = { width: 820, height: 1000 }
const PHONE = { width: 390, height: 780 }

/** The card on show: the English tab has its own, which is hidden while Íslenska is open. */
const birting = (page: Page) => page.locator('.vs-birting:visible')
/** The Icelandic name field, the first of the fields. */
const heiti = (page: Page) =>
  page
    .getByRole('tabpanel', { name: 'Íslenska', exact: true })
    .getByRole('textbox', { name: 'Heiti', exact: true })
/** Vista and Eyða by class: their names change while they work (Vistar…, Vistað, Eyði…). */
const saveButton = (card: Locator) => card.locator('button.vs-save:not(.vs-save-delete)')
const deleteButton = (card: Locator) => card.locator('button.vs-save-delete')
const box = async (locator: Locator) => {
  const found = await locator.boundingBox()
  if (!found) throw new Error('not on the page')
  return found
}

/** A saved project, so the card has all its buttons: a project has Forskoða and a slug. */
async function savedProject(page: Page, name = unique('Birtingarverkefni')) {
  await page.goto('/vefstjorn/projects/_new')
  await heiti(page).fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/(?!_new)/)
  return name
}

test('on a laptop Birting is at the top of the right column, no wider than it, and does not stick', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP)
  await savedProject(page)
  const card = birting(page)

  const at = await box(card)
  const field = await box(heiti(page))
  expect(at.x).toBeGreaterThan(field.x + field.width)
  expect(at.width).toBeLessThanOrEqual(340)
  // At the top of the editor, level with the first card of fields.
  expect(at.y).toBeLessThan(field.y)

  // Top to bottom: the status, Forskoða, Vista, Eyða.
  const status = card.getByRole('radio', { name: 'Drög', exact: true })
  const forskoda = card.getByRole('button', { name: 'Forskoða', exact: true })
  const tops = await Promise.all(
    [status, forskoda, saveButton(card), deleteButton(card)].map(
      async (locator) => (await box(locator)).y,
    ),
  )
  for (const [i, top] of tops.entries()) {
    if (i > 0) expect(top).toBeGreaterThan(tops[i - 1] ?? Infinity)
  }

  // The fields run past the window; the card scrolls away with them and covers nothing.
  await page.mouse.wheel(0, 400)
  await expect.poll(async () => (await box(card)).y).toBeLessThan(0)
  const settings = page.locator('.vs-card', {
    has: page.getByRole('heading', { name: 'Stillingar', exact: true }),
  })
  const scrolled = await box(card)
  expect((await box(settings)).y).toBeGreaterThanOrEqual(scrolled.y + scrolled.height)
})

test('on a tablet Birting is above the fields and narrower than the window', async ({ page }) => {
  await page.setViewportSize(TABLET)
  await savedProject(page)
  const at = await box(birting(page))
  const field = await box(heiti(page))
  expect(at.y + at.height).toBeLessThanOrEqual(field.y)
  expect(at.width).toBeLessThanOrEqual(340)
})

test('on a phone Birting is above the fields and as wide as they are, and does not stick', async ({
  page,
}) => {
  await page.setViewportSize(PHONE)
  await savedProject(page)
  const card = birting(page)
  const at = await box(card)
  const field = await box(heiti(page))
  expect(at.y + at.height).toBeLessThanOrEqual(field.y)
  // The card and the cards of fields have the same width.
  const fieldsCard = await box(
    page.locator('.vs-card', { has: page.getByRole('textbox', { name: 'Heiti', exact: true }) }),
  )
  expect(Math.abs(at.width - fieldsCard.width)).toBeLessThan(1)

  await page.mouse.wheel(0, 600)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await expect(saveButton(card)).not.toBeInViewport()
})

test('the toggles and the address are in Stillingar, not in Birting', async ({ page }) => {
  await page.setViewportSize(LAPTOP)
  await savedProject(page)
  const settings = page.getByRole('heading', { name: 'Stillingar', exact: true })
  await expect(settings).toBeVisible()
  const card = page.locator('.vs-card', { has: settings })
  await expect(card.getByRole('checkbox', { name: 'Sýna á forsíðu', exact: true })).toBeAttached()
  await expect(card.getByText('Slóð', { exact: true })).toBeVisible()
  await expect(birting(page).getByRole('checkbox')).toHaveCount(0)
  await expect(birting(page).getByText('Slóð', { exact: true })).toHaveCount(0)
  // Under Birting in the same column.
  expect((await box(card)).y).toBeGreaterThan((await box(birting(page))).y)
})

test('a page has a Birting card with Vista only', async ({ page }) => {
  await page.setViewportSize(LAPTOP)
  await page.goto('/vefstjorn/pages/privacy')
  const card = birting(page)
  await expect(card.getByRole('button', { name: 'Vista', exact: true })).toBeVisible()
  await expect(card.getByRole('button')).toHaveCount(1)
  await expect(card.getByRole('radio')).toHaveCount(0)
})

test('Óvistaðar breytingar shows from the first edit until the save, and moves nothing', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP)
  const name = await savedProject(page)
  const card = birting(page)
  const marker = card.getByText('Óvistaðar breytingar', { exact: true })
  await expect(marker).toBeHidden()
  const before = await box(card)

  // Not the End key: on macOS it scrolls the page, which moves the card in the window.
  await heiti(page).fill(`${name} 2`)
  await expect(marker).toBeVisible()
  expect(await box(card)).toEqual(before)

  await card.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(card.getByRole('button', { name: 'Vistað', exact: true })).toBeVisible()
  await expect(marker).toBeHidden()

  await card.getByRole('radio', { name: 'Birt', exact: true }).check()
  await expect(marker).toBeVisible()
})

test('Eyða asks first; cancelling keeps the item, confirming deletes it', async ({ page }) => {
  await page.setViewportSize(LAPTOP)
  const name = await savedProject(page)
  const dialog = page.getByRole('alertdialog')
  const eyda = deleteButton(birting(page))
  await expect(eyda).toHaveAccessibleName('Eyða')

  await eyda.click()
  await expect(
    dialog.getByRole('heading', { name: 'Eyða þessu verkefni?', exact: true }),
  ).toBeVisible()
  await expect(dialog).toContainText(`„${name}“ verður eytt fyrir fullt og allt.`)
  await expect(dialog).toContainText('Þýðingarnar á ensku eyðast líka.')
  await expect(dialog).toContainText('Myndirnar verða áfram í myndasafninu.')
  const shown = await box(dialog)
  expect(Math.abs(shown.x + shown.width / 2 - LAPTOP.width / 2)).toBeLessThan(2)
  expect(Math.abs(shown.y + shown.height / 2 - LAPTOP.height / 2)).toBeLessThan(2)
  // Focus starts on the safe choice.
  await expect(dialog.getByRole('button', { name: 'Hætta við', exact: true })).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(eyda).toBeFocused()
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/(?!_new)/)

  await eyda.click()
  await dialog.getByRole('button', { name: 'Hætta við', exact: true }).click()
  await expect(dialog).toBeHidden()

  // A click outside it cancels too. One on its padding doesn't, nor a drag that ends outside.
  await eyda.click()
  const open = await box(dialog)
  await page.mouse.click(open.x + 5, open.y + 5)
  await expect(dialog).toBeVisible()
  await page.mouse.move(open.x + 5, open.y + 5)
  await page.mouse.down()
  await page.mouse.move(10, 10)
  await page.mouse.up()
  await expect(dialog).toBeVisible()
  await page.mouse.click(10, 10)
  await expect(dialog).toBeHidden()
  await expect(eyda).toBeFocused()
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/(?!_new)/)

  // Hold the delete, so Eyða can be seen working.
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/cms/admin/content/**', async (route) => {
    if (route.request().method() === 'DELETE') await held
    await route.continue()
  })
  await eyda.click()
  await dialog.getByRole('button', { name: 'Já, eyða verkefni', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(eyda).toHaveAccessibleName('Eyði…')
  // Nothing in the form can be changed meanwhile.
  await expect(page.locator('form.vs-editor')).toHaveJSProperty('inert', true)

  release?.()
  await expect(eyda).toHaveAccessibleName('Eytt')
  // Once "Eytt" has been seen, the list is shown without the item.
  await expect(page).toHaveURL(/\/vefstjorn\/projects$/)
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
})

test('a delete that fails says why and leaves the item', async ({ page }) => {
  await page.setViewportSize(LAPTOP)
  await savedProject(page)
  await page.route('**/api/cms/admin/content/**', (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ status: 500, json: { error: 'nope' } })
      : route.continue(),
  )
  const card = birting(page)
  await deleteButton(card).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Já, eyða verkefni', exact: true })
    .click()
  await expect(card.getByRole('status')).toHaveText('Ekki tókst að eyða. Reyndu aftur.')
  await expect(deleteButton(card)).toHaveAccessibleName('Eyða')
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/(?!_new)/)
  await expect(page.locator('form.vs-editor')).toHaveJSProperty('inert', false)
})

test('Eyða deletes the item on screen, not one left while it was still saving', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP)
  const [first, second] = [unique('Hjólaskófla'), unique('Smágrafa')]
  for (const name of [first, second]) {
    const res = await page.request.post('/api/cms/admin/content/equipment', {
      data: { data: { name } },
    })
    expect(res.status()).toBe(201)
  }
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('link', { name: first, exact: true }).click()

  // Hold the first item's save until the second one is open.
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/cms/admin/content/**', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    const response = await route.fetch()
    await held
    // The page that asked may be gone by now.
    await route.fulfill({ response }).catch(() => undefined)
  })
  await heiti(page).fill(`${first} breytt`)
  await saveButton(birting(page)).click()
  await expect(saveButton(birting(page))).toHaveAttribute('data-state', 'saving')
  await page.getByRole('main').getByRole('link', { name: 'Tæki', exact: true }).click()
  await page.getByRole('link', { name: second, exact: true }).click()
  await expect(heiti(page)).toHaveValue(second)
  release?.()

  await deleteButton(birting(page)).click()
  const dialog = page.getByRole('alertdialog')
  // Each kind of item is asked about in its own words.
  await expect(dialog.getByRole('heading', { name: 'Eyða þessu tæki?', exact: true })).toBeVisible()
  await expect(dialog).toContainText(second)
  await dialog.getByRole('button', { name: 'Já, eyða tæki', exact: true }).click()
  await expect(page).toHaveURL(/\/vefstjorn\/equipment$/)
  await expect(page.getByRole('link', { name: `${first} breytt`, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: second, exact: true })).toHaveCount(0)
})

test('a link clicked while Eytt shows is not overridden by a jump to the list', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP)
  await savedProject(page)
  await deleteButton(birting(page)).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Já, eyða verkefni', exact: true })
    .click()
  await expect(deleteButton(birting(page))).toHaveAttribute('data-state', 'saved')
  await page
    .getByRole('navigation', { name: 'Vefstjórn', exact: true })
    .getByRole('link', { name: 'Myndasafn', exact: true })
    .click()
  await expect(page).toHaveURL(/\/vefstjorn\/media$/)
  // Past the time the jump would have come.
  await page.waitForTimeout(1600)
  await expect(page).toHaveURL(/\/vefstjorn\/media$/)
})

for (const [screen, size] of [
  ['laptop', LAPTOP],
  ['phone', PHONE],
] as const) {
  test(`on a ${screen} the English tab is laid out before its texts arrive`, async ({ page }) => {
    await page.setViewportSize(size)
    await savedProject(page)
    const help = page.getByText('Textinn er vélþýddur yfir á ensku eftir hverja vistun.', {
      exact: true,
    })
    await expect(help).toBeVisible()
    const icelandic = await box(birting(page))

    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      (url) => url.searchParams.get('locale') === 'en',
      async (route) => {
        await held
        await route.continue()
      },
    )
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
    const card = english.locator('.vs-birting')
    await expect(english.getByRole('status')).toHaveText('Hleður…')
    await expect(card.locator('button.vs-save')).toBeDisabled()
    await expect(help).toBeHidden()
    // Where the Icelandic card was, and it stays there once the texts are in.
    const before = await box(card)
    expect([before.x, before.y, before.width]).toEqual([icelandic.x, icelandic.y, icelandic.width])

    release?.()
    await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toBeVisible()
    expect(await box(card)).toEqual(before)
  })
}

test('Vista on the English tab is in the same card, and the tab stays after saving', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP)
  await savedProject(page)
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const heiti = english.getByRole('textbox', { name: 'Heiti', exact: true })
  // The machine translation lands after the save; reopening the tab loads the latest.
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(heiti).toHaveValue(/^\[en] /, { timeout: 1000 })
  }).toPass()

  const card = english.locator('.vs-birting')
  await expect(card.getByRole('button', { name: 'Vista', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Eyða', exact: true })).toHaveCount(0)
  // At the top of the right column, like the Icelandic one.
  expect((await box(card)).x).toBeGreaterThan((await box(heiti)).x + (await box(heiti)).width)

  await heiti.fill('Birting test')
  await expect(card.getByText('Óvistaðar breytingar', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(card.getByRole('button', { name: 'Vistað', exact: true })).toBeVisible()
  await expect(card.getByText('Óvistaðar breytingar', { exact: true })).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Enska', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(heiti).toHaveValue('Birting test')
})
