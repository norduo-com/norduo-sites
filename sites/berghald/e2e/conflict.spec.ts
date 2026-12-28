import { expect, test } from '@playwright/test'

import { expectSaved, saveButton, saveStatus, unique } from './admin'

const CONFLICT =
  'Þessu var breytt annars staðar. Afritaðu það sem þú vilt halda og endurhladdu síðunni.'

test('a save from a stale tab is refused, says so, and keeps what was typed', async ({ page }) => {
  const name = unique('Kranabíll')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByLabel('Lýsing').fill('Fyrsta útgáfa')
  await saveButton(page).click()
  await expectSaved(page)
  await expect(page).toHaveURL(/\/vefstjorn\/equipment\/[0-9a-f-]{36}$/)

  // A second tab opens the same item and saves a change first.
  const other = await page.context().newPage()
  await other.goto(page.url())
  await other.getByLabel('Lýsing').fill('Breytt í hinum flipanum')
  await saveButton(other).click()
  await expectSaved(other)

  // The first tab still shows the old version and saves its own change.
  await page.getByLabel('Lýsing').fill('Breytt í fyrsta flipanum')
  await saveButton(page).click()
  await expect(saveStatus(page)).toHaveText(CONFLICT)
  await expect(page.getByLabel('Lýsing')).toHaveValue('Breytt í fyrsta flipanum')

  // Nothing was overwritten: after a reload the other tab's text is what is stored.
  await page.reload()
  await expect(page.getByLabel('Lýsing')).toHaveValue('Breytt í hinum flipanum')
})

test('saving again in the same tab keeps working: each save moves the version on', async ({
  page,
}) => {
  const name = unique('Smágrafa')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await saveButton(page).click()
  await expectSaved(page)

  for (const text of ['Önnur útgáfa', 'Þriðja útgáfa']) {
    await page.getByLabel('Lýsing').fill(text)
    await saveButton(page).click()
    await expectSaved(page)
  }
})
