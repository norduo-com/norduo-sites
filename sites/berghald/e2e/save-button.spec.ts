import { expect, type Page, test } from '@playwright/test'

import { expectSaved, saveButton, saveStatus, unique } from './admin'

// The parts inside the button are reached from it: saveButton(page).locator('.vs-save-check').

/** Holds the next save until the returned function is called, so saving can be looked at. */
async function holdSaves(page: Page) {
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/cms/admin/**', async (route) => {
    if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) await held
    await route.continue()
  })
  return () => release?.()
}

async function newItem(page: Page) {
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(unique('Hjólaskófla'))
  await saveButton(page).click()
  await expectSaved(page)
}

test('the save button says Vistað itself, moves nothing, and returns to Vista on an edit', async ({
  page,
}) => {
  await newItem(page)
  const button = saveButton(page)
  await expect(button).toHaveAccessibleName('Vistað')

  // Back to Vista on the next edit.
  await page.getByLabel('Lýsing').fill('Fyrsta útgáfa')
  await expect(button).toHaveAccessibleName('Vista')
  await expect(saveStatus(page)).toHaveText('')

  const eyda = page.getByRole('button', { name: 'Eyða', exact: true })
  // Layout positions, so scrolling to the button and its hover lift don't count as movement.
  const layout = () =>
    Promise.all(
      [button, eyda].map((locator) =>
        locator.evaluate((el: HTMLElement) => [
          el.offsetTop,
          el.offsetLeft,
          el.offsetWidth,
          el.offsetHeight,
        ]),
      ),
    )
  const before = await layout()

  const release = await holdSaves(page)
  await button.click()
  await expect(button).toHaveAttribute('data-state', 'saving')
  await expect(button).toHaveAccessibleName('Vistar…')
  // Not `disabled`: it keeps focus, and a second press does nothing.
  await expect(button).toBeFocused()
  await expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(await layout()).toEqual(before)

  release()
  await expect(button).toHaveAttribute('data-state', 'saved')
  await expectSaved(page)
  expect(await layout()).toEqual(before)
})

test('after a moment Vistað is Vista again, ready for another save', async ({ page }) => {
  await page.clock.install()
  await newItem(page)
  await page.getByLabel('Lýsing').fill('Fyrsta útgáfa')
  // Time stands still from here, so the moment can be stepped through.
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000))
  const button = saveButton(page)
  await button.click()
  await expect(button).toHaveAccessibleName('Vistað')

  await page.clock.runFor(2000)
  await expect(button).toHaveAccessibleName('Vistað')
  await page.clock.runFor(2000)
  await expect(button).toHaveAccessibleName('Vista')
  await expect(button).toHaveAttribute('data-state', 'idle')

  // A second save, with nothing edited, shows the same again.
  await button.click()
  await expect(button).toHaveAccessibleName('Vistað')
})

test('a failed save goes back to Vista and shows why', async ({ page }) => {
  await newItem(page)
  await page.getByLabel('Lýsing').fill('Fer ekki í gegn')
  await page.route('**/api/cms/admin/content/**', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 500, json: { error: 'nope' } })
      : route.continue(),
  )
  await saveButton(page).click()
  await expect(saveStatus(page)).toHaveText('Ekki tókst að vista. Reyndu aftur.')
  await expect(saveStatus(page)).toBeVisible()
  await expect(saveButton(page)).toHaveAccessibleName('Vista')
})

test('the English save button does the same', async ({ page }) => {
  await newItem(page)
  const english = page.getByRole('tabpanel', { name: 'Enska', exact: true })
  const heiti = english.getByRole('textbox', { name: 'Heiti', exact: true })
  // The machine translation lands after the save; reopening the tab loads the latest.
  await expect(async () => {
    await page.getByRole('tab', { name: 'Íslenska', exact: true }).click()
    await page.getByRole('tab', { name: 'Enska', exact: true }).click()
    await expect(heiti).toHaveValue(/^\[en] /, { timeout: 1000 })
  }).toPass()

  await heiti.fill('Wheel loader')
  await saveButton(page).click()
  await expect(saveButton(page)).toHaveAccessibleName('Vistað')
  await expectSaved(english)
  await heiti.fill('Wheel loader 2')
  await expect(saveButton(page)).toHaveAccessibleName('Vista')
})

test('with reduced motion the green and the check are there at once, without animation', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await newItem(page)
  const button = saveButton(page)
  await expect(button.locator('.vs-save-check')).toBeVisible()
  await expect(button.locator('.vs-save-check')).toHaveCSS('animation-name', 'none')
  await expect(button.locator('.vs-save-fill')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await expect(button.locator('.vs-save-saving')).toBeHidden()
})
