import { expect, test } from '@playwright/test'

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

// Other tests save at the same time; one project (desktop) keeps the latest edits readable.
test.skip(({ isMobile }) => isMobile, 'reads site-wide edits and counts')

test('Yfirlit shows the latest edit and opens it', async ({ page, request }) => {
  const name = unique('Beltagrafa')
  const res = await request.post('/api/cms/admin/content/equipment', {
    data: { status: 'draft', data: { name, description: 'Prófun' } },
  })
  expect(res.status()).toBe(201)

  await page.goto('/vefstjorn')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /^(Góðan daginn|Góðan dag|Gott kvöld)$/,
  )
  const recent = page.getByRole('region', { name: 'Nýlega breytt', exact: true })
  const link = recent.getByRole('link', { name: new RegExp(name) })
  await expect(link).toContainText('Tæki')
  await expect(link).toContainText('Drög')

  await link.click()
  await expect(page).toHaveURL(/\/vefstjorn\/equipment\/[\w-]+$/)
  await expect(page.getByRole('textbox', { name: /^Heiti/ })).toHaveValue(name)
})

test('Yfirlit counts Birt and Drög per collection', async ({ page, request }) => {
  await expect(async () => {
    const res = await request.get('/api/cms/admin/content/equipment')
    const statuses = ((await res.json()) as { status: string }[]).map((i) => i.status)
    const published = statuses.filter((s) => s === 'published').length
    const drafts = statuses.length - published

    await page.goto('/vefstjorn')
    const counts = page.getByRole('region', { name: 'Efni', exact: true })
    await expect(counts.getByRole('link', { name: /^Tæki/ })).toHaveText(
      `TækiBirt: ${String(published)} · Drög: ${String(drafts)}`,
      { timeout: 2000 },
    )
  }).toPass()
})

test('Yfirlit links to the site’s shortcuts', async ({ page }) => {
  await page.goto('/vefstjorn')
  const shortcuts = page.getByRole('navigation', { name: 'Flýtileiðir', exact: true })
  await expect(shortcuts.getByRole('link', { name: 'Nýtt verkefni', exact: true })).toHaveAttribute(
    'href',
    '/vefstjorn/projects/_new',
  )
  await expect(
    shortcuts.getByRole('link', { name: 'Hlaða upp myndum', exact: true }),
  ).toHaveAttribute('href', '/vefstjorn/media')
})
