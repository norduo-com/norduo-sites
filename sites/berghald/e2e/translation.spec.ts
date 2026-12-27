import { expect, type Page, test } from '@playwright/test'

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

/**
 * Waits until the machine translation that follows a first save has landed, so a later English
 * save isn't overwritten by it; ends on the English tab. Local builds use the fake translator.
 */
async function waitForTranslation(page: Page, name: string) {
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
      `[en] ${name}`,
      { timeout: 1000 },
    )
  }).toPass()
}

// Local builds use the fake translator (TRANSLATOR=fake): "[en] <Icelandic>".
test('saving Icelandic fills the English, which can be typed over by hand', async ({ page }) => {
  const name = unique('Kranabíll')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Enska', exact: true })).toBeDisabled()
  await page.getByLabel('Heiti').fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  // The translation runs after the save; reopening the tab loads the latest.
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
      `[en] ${name}`,
      {
        timeout: 1000,
      },
    )
  }).toPass()
  // Nothing asks for the translation to be checked.
  await expect(english.getByText('Óyfirfarið', { exact: true })).toHaveCount(0)
  await expect(english.getByRole('button', { name: /Samþykkja/ })).toHaveCount(0)

  await english.getByRole('textbox', { name: 'Heiti', exact: true }).fill('Crane truck')
  await english.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(english.getByRole('status')).toHaveText('Vistað')
  await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
    'Crane truck',
  )

  // Still there after reopening: the server stored it.
  await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
    'Crane truck',
  )
})

test('the English form has the Icelandic columns, and unsaved work in either language survives a switch', async ({
  page,
}) => {
  const name = unique('Beltagrafa')
  // Wide enough for the form's second column.
  await page.setViewportSize({ width: 1800, height: 1000 })
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  const icelandic = page.getByRole('tabpanel', { name: 'Íslenska', exact: true })
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const tab = (label: string) => page.getByRole('tab', { name: label, exact: true })
  const heiti = (panel: typeof english) =>
    panel.getByRole('textbox', { name: 'Heiti', exact: true })
  // The save button says Vistað from a save until the next edit.
  const save = (panel: typeof english) => panel.getByRole('button', { name: /^Vistað?$/ })
  /** Whether saving sits beside the first field (two columns) rather than below it. */
  const besideField = async (panel: typeof english) => {
    const field = await heiti(panel).boundingBox()
    const button = await save(panel).boundingBox()
    if (!field || !button) throw new Error('not visible')
    return button.x >= field.x + field.width
  }

  expect(await besideField(icelandic)).toBe(true)
  await waitForTranslation(page, name)
  await expect(heiti(english)).toBeVisible()
  expect(await besideField(english)).toBe(true)

  // Unsaved English survives a switch to Icelandic and back, and so does unsaved Icelandic.
  await heiti(english).fill('Belt excavator')
  await tab('Íslenska').click()
  await heiti(icelandic).fill(`${name} breytt`)
  await tab('Enska').click()
  await expect(heiti(english)).toHaveValue('Belt excavator')
  await tab('Íslenska').click()
  await expect(heiti(icelandic)).toHaveValue(`${name} breytt`)

  // Saving the English leaves the unsaved Icelandic as it is, and the stored Icelandic alone.
  await tab('Enska').click()
  await save(english).click()
  await expect(english.getByRole('status')).toHaveText('Vistað')
  await tab('Íslenska').click()
  await expect(heiti(icelandic)).toHaveValue(`${name} breytt`)
  await page.reload()
  await page.getByRole('button', { name: name, exact: false }).first().click()
  await expect(heiti(icelandic)).toHaveValue(name)
  await tab('Enska').click()
  await expect(heiti(english)).toHaveValue('Belt excavator')
})

test('English edits kept across a switch are not lost when saving Icelandic moved the English on', async ({
  page,
}) => {
  const name = unique('Valtari')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const heiti = english.getByRole('textbox', { name: 'Heiti', exact: true })
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  await expect(heiti).toBeVisible()
  await heiti.fill('Roller')

  // Icelandic is saved from elsewhere, which translates the English again.
  const list = (await (await page.request.get('/api/cms/admin/content/equipment')).json()) as {
    slug: string
    data: { name?: string }
  }[]
  const slug = list.find((item) => item.data.name === name)?.slug
  expect(slug).toBeTruthy()
  const res = await page.request.put(`/api/cms/admin/content/equipment/${slug}`, {
    data: { locale: 'is', data: { name: `${name} breytt` } },
  })
  expect(res.ok()).toBe(true)

  // The save is refused once, keeps the typed text and says why; the next one goes through.
  await english.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(english.getByRole('status')).toContainText('Enska útgáfan breyttist á meðan')
  await expect(heiti).toHaveValue('Roller')
  await expect(async () => {
    // "Vistað" once a try has gone through, should the check below have timed out first.
    await english.getByRole('button', { name: /^Vistað?$/ }).click()
    await expect(english.getByRole('status')).toHaveText('Vistað', { timeout: 1500 })
  }).toPass()
  await expect(heiti).toHaveValue('Roller')
})

test('the English form has the search engine texts, and they save', async ({ page }) => {
  const name = unique('Verkefni')
  await page.setViewportSize({ width: 1800, height: 1000 })
  await page.goto('/vefstjorn/projects/_new')
  await page.getByLabel('Heiti').fill(name)
  // A text with no Icelandic has no English either, so the Icelandic title comes first.
  await page.getByLabel('Titill', { exact: true }).fill('Garðverkefni')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  await waitForTranslation(page, name)
  const seo = english.getByRole('group', { name: 'Leitarvélar og deiling', exact: true })
  await expect(seo).toBeVisible()
  await seo.getByLabel('Titill', { exact: true }).fill('Garden project')
  await english.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(english.getByRole('status')).toHaveText('Vistað')

  await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  await expect(seo.getByLabel('Titill', { exact: true })).toHaveValue('Garden project')
})

test('a text still waiting for its translation says so', async ({ page }) => {
  const name = unique('Smágrafa')
  // `translate=0` leaves the English pending, as a spent daily allowance does.
  const res = await page.request.post('/api/cms/admin/content/equipment?translate=0', {
    data: { data: { name } },
  })
  expect(res.ok()).toBe(true)

  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name, exact: false }).first().click()
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  await expect(english.getByText('Bíður þýðingar', { exact: true })).toHaveCount(1)
  await english.getByRole('textbox', { name: 'Heiti', exact: true }).fill('Mini excavator')
  await expect(english.getByText('Bíður þýðingar', { exact: true })).toHaveCount(0)
})

test('a text whose translation failed says so', async ({ page }) => {
  // The fake translator fails a text holding "[fail]".
  const name = unique('Grafa [fail]')
  const res = await page.request.post('/api/cms/admin/content/equipment', {
    data: { data: { name } },
  })
  expect(res.ok()).toBe(true)

  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name, exact: false }).first().click()
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  // The translation runs after the save; reopening the tab loads the latest.
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(english.getByText('Þýðing tókst ekki', { exact: true })).toHaveCount(1, {
      timeout: 1000,
    })
  }).toPass()
})
