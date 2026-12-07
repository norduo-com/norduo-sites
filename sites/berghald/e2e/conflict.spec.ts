import { expect, test } from '@playwright/test'

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

const CONFLICT =
  'Þessu var breytt annars staðar. Afritaðu það sem þú vilt halda og endurhlaðið síðunni.'

test('a save from a stale tab is refused, says so, and keeps what was typed', async ({ page }) => {
  const name = unique('Kranabíll')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByLabel('Lýsing').fill('Fyrsta útgáfa')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  // A second tab opens the same item and saves a change first.
  const other = await page.context().newPage()
  await other.goto('/vefstjorn/equipment')
  await other.getByRole('button', { name: new RegExp(name) }).click()
  await other.getByLabel('Lýsing').fill('Breytt í hinum flipanum')
  await other.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(other.getByRole('status')).toHaveText('Vistað')

  // The first tab still shows the old version and saves its own change.
  await page.getByLabel('Lýsing').fill('Breytt í fyrsta flipanum')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText(CONFLICT)
  await expect(page.getByLabel('Lýsing')).toHaveValue('Breytt í fyrsta flipanum')

  // Nothing was overwritten: after a reload the other tab's text is what is stored.
  await page.reload()
  await page.getByRole('button', { name: new RegExp(name) }).click()
  await expect(page.getByLabel('Lýsing')).toHaveValue('Breytt í hinum flipanum')
})

test('saving again in the same tab keeps working: each save moves the version on', async ({
  page,
}) => {
  const name = unique('Smágrafa')
  await page.goto('/vefstjorn/equipment')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(name)
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Vistað')

  for (const text of ['Önnur útgáfa', 'Þriðja útgáfa']) {
    await page.getByLabel('Lýsing').fill(text)
    await page.getByRole('button', { name: 'Vista', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Vistað')
  }
})
