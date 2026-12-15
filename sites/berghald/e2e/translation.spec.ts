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
test('saving Icelandic fills the English as unreviewed; editing the English reviews it', async ({
  page,
}) => {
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
  const reviewed = english.getByRole('switch', { name: 'Heiti: Yfirfarið', exact: true })
  await expect(reviewed).not.toBeChecked()

  await english.getByRole('textbox', { name: 'Heiti', exact: true }).fill('Crane truck')
  // While it is being edited the switch hides: saving makes the text reviewed.
  await expect(reviewed).toBeHidden()
  await english.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(english.getByRole('status')).toHaveText('Vistað')
  await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
    'Crane truck',
  )
  await expect(reviewed).toBeChecked()

  // Still reviewed after reopening: the server stored it so.
  await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  await expect(english.getByRole('textbox', { name: 'Heiti', exact: true })).toHaveValue(
    'Crane truck',
  )
  await expect(reviewed).toBeChecked()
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

test('approving a machine translation, and undoing it, leaves the text as it is', async ({
  page,
}) => {
  const name = unique('Smágrafa')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const reviewed = english.getByRole('switch', { name: 'Heiti: Yfirfarið', exact: true })
  const heiti = english.getByRole('textbox', { name: 'Heiti', exact: true })
  const live = english.locator('[aria-live="polite"]')
  // Open until the machine translation has arrived: Óyfirfarið, so the switch is off.
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(reviewed).not.toBeChecked({ timeout: 1000 })
    await expect(heiti).toHaveValue(`[en] ${name}`, { timeout: 1000 })
  }).toPass()
  await expect(english.getByText('Óyfirfarið', { exact: true })).toHaveCount(0)

  await reviewed.click()
  await expect(live).toHaveText('Þýðing á „Heiti“ yfirfarin')
  await expect(reviewed).toBeChecked()
  await expect(heiti).toHaveValue(`[en] ${name}`)

  // Undoing says nothing on the page, only to screen readers, and keeps the text.
  await reviewed.click()
  await expect(live).toHaveText('Merkið tekið af „Heiti“. Textinn er óbreyttur.')
  await expect(reviewed).not.toBeChecked()
  await expect(heiti).toHaveValue(`[en] ${name}`)
})
