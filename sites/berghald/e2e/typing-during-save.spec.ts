import { expect, type Locator, type Page, test } from '@playwright/test'

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

// Eyða has the same animation, so it has the class too.
const save = (page: Page) => page.locator('button.vs-save:not(.vs-save-delete):visible')

const birting = (page: Page) => page.locator('.vs-birting:visible')
const unsaved = (page: Page) => birting(page).getByText('Óvistaðar breytingar', { exact: true })

/**
 * What a save leaves when more was typed while it ran: no "Vistað", and the edits marked as
 * unsaved. The line is checked, since the button is "Vista" again after a moment either way.
 */
async function expectStillUnsaved(page: Page) {
  await expect(birting(page).getByRole('status')).toHaveText('')
  await expect(save(page)).toHaveAccessibleName('Vista')
  await expect(unsaved(page)).toBeVisible()
}

/**
 * Delays the response to the next saves until the returned function is called, so there is
 * time to type while one is running. With `conflict`, the save is refused as one instead.
 */
async function delaySaves(page: Page, { conflict = false } = {}) {
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/cms/admin/content/**', async (route) => {
    if (!['POST', 'PUT'].includes(route.request().method())) return route.continue()
    if (conflict) {
      await held
      return route.fulfill({ status: 409, json: { error: 'conflict' } })
    }
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  return async () => {
    release?.()
    await expect(save(page)).not.toHaveAttribute('data-state', 'saving')
    await page.unroute('**/api/cms/admin/content/**')
  }
}

/** Presses Vista and returns once the save is running. */
async function startSave(button: Locator) {
  await button.click()
  await expect(button).toHaveAttribute('data-state', 'saving')
}

async function newEquipment(page: Page) {
  const name = unique('Valtari')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  // English is only stored for fields that have Icelandic text.
  await page.getByLabel('Lýsing').fill('Lítill valtari')
  await save(page).click()
  await expect(save(page)).toHaveAccessibleName('Vistað')
  return name
}

test('text typed while a save is running is kept and can be saved', async ({ page }) => {
  const name = await newEquipment(page)
  const description = page.getByLabel('Lýsing')
  await description.fill('Fyrst')

  const release = await delaySaves(page)
  await startSave(save(page))
  await description.fill('Fyrst og svo meira')
  await release()

  await expect(description).toHaveValue('Fyrst og svo meira')
  await expectStillUnsaved(page)

  await save(page).click()
  await expect(save(page)).toHaveAccessibleName('Vistað')
  await expect(unsaved(page)).toBeHidden()
  await page.reload()
  await page.getByRole('button', { name }).click()
  await expect(description).toHaveValue('Fyrst og svo meira')
})

test('the same on a first save, where the server fills in the address', async ({ page }) => {
  const id = crypto.randomUUID().slice(0, 8)
  await page.goto('/vefstjorn/projects')
  await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
  const title = page.getByLabel('Heiti')
  await title.fill(`Stoðveggur ${id}`)

  const release = await delaySaves(page)
  await startSave(save(page))
  await title.fill(`Stoðveggur ${id} við húsið`)
  await release()

  await expect(title).toHaveValue(`Stoðveggur ${id} við húsið`)
  await expect(page.getByText(`stodveggur-${id}`, { exact: true })).toBeVisible()
  await expectStillUnsaved(page)

  // A draft's address follows its title, so the second save moves it.
  await save(page).click()
  await expect(save(page)).toHaveAccessibleName('Vistað')
  await page.reload()
  await expect(title).toHaveValue(`Stoðveggur ${id} við húsið`)
  await expect(page.getByText(`stodveggur-${id}-vid-husid`, { exact: true })).toBeVisible()
})

/** A new item opened in English, once the machine translation of its first save is there. */
async function englishForm(page: Page) {
  const name = await newEquipment(page)
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const heiti = english.getByRole('textbox', { name: 'Heiti', exact: true })
  const lysing = english.getByRole('textbox', { name: 'Lýsing', exact: true })
  const reopen = async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  }
  await expect(async () => {
    await reopen()
    await expect(heiti).toHaveValue(`[en] ${name}`, { timeout: 1000 })
  }).toPass()
  return { name, heiti, lysing, reopen }
}

test('the English form keeps text typed while a save is running', async ({ page }) => {
  const { name, heiti, lysing, reopen } = await englishForm(page)
  await heiti.fill('Road roller')

  const release = await delaySaves(page)
  await startSave(save(page))
  await heiti.fill('Road roller, small')
  await lysing.fill('Typed during the save')
  await release()

  await expect(heiti).toHaveValue('Road roller, small')
  await expect(lysing).toHaveValue('Typed during the save')
  await expectStillUnsaved(page)
  // Still unsaved, so opening the tab again must not reload over it.
  await reopen()
  await expect(heiti).toHaveValue('Road roller, small')
  await expect(lysing).toHaveValue('Typed during the save')

  await save(page).click()
  await expect(save(page)).toHaveAccessibleName('Vistað')
  await page.reload()
  await page.getByRole('button', { name }).click()
  await page.getByRole('tab', { name: 'Enska', exact: true }).click()
  await expect(heiti).toHaveValue('Road roller, small')
  await expect(lysing).toHaveValue('Typed during the save')
})

test('the English form keeps it when the save is refused as a conflict', async ({ page }) => {
  const { heiti, lysing } = await englishForm(page)
  await heiti.fill('Road roller')

  const release = await delaySaves(page, { conflict: true })
  await startSave(save(page))
  await lysing.fill('Typed during the save')
  await release()

  await expect(page.getByRole('status')).toContainText('breyttist')
  await expect(heiti).toHaveValue('Road roller')
  await expect(lysing).toHaveValue('Typed during the save')
})
