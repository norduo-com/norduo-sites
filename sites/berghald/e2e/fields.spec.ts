import { expect, type Locator, test } from '@playwright/test'

/** Opens a month picker, steps to `year` with its arrows and picks the month. */
async function pickMonth(period: Locator, end: 'Frá' | 'Til', year: number, month: string) {
  await period.getByRole('button', { name: new RegExp(`^${end} `) }).click()
  const panel = period.getByRole('group', { name: /^Mánuðir ársins / })
  const shown = Number(
    (
      await panel
        .getByText(/\d{4}$/)
        .first()
        .textContent()
    )?.slice(-4),
  )
  const arrow = shown > year ? 'Fyrra ár' : 'Næsta ár'
  for (let n = Math.abs(shown - year); n > 0; n--) {
    await panel.getByRole('button', { name: arrow }).click()
  }
  await panel.getByRole('button', { name: month, exact: true }).click()
  await expect(panel).toBeHidden()
}

/** The local D1 persists between runs, so every item gets a name no other run uses. */
const tag = () => crypto.randomUUID().slice(0, 8)

test('a project saves services, work period and rich text, and gets a slug', async ({ page }) => {
  const id = tag()
  const service = `Hellulögn ${id}`
  await page.goto('/vefstjorn/services')
  await page.getByRole('button', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(service)
  await page.getByRole('group', { name: 'Árstíðir', exact: true }).getByLabel('Sumar').check()
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByText('Vistað', { exact: true })).toBeVisible()

  const title = `Garður í Garðabæ ${id}`
  await page.goto('/vefstjorn/projects')
  await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
  await page.getByLabel('Heiti').fill(title)
  await page.getByRole('group', { name: 'Þjónusta', exact: true }).getByLabel(service).check()
  const period = page.getByRole('group', { name: 'Verktími', exact: true })
  await pickMonth(period, 'Frá', 2024, 'maí')
  await pickMonth(period, 'Til', 2024, 'ágúst')

  const body = page.getByRole('textbox', { name: 'Texti', exact: true })
  await body.click()
  await body.pressSequentially('Steyptar tröppur')
  await body.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Feitletrað', exact: true }).click()

  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByText('Vistað', { exact: true })).toBeVisible()
  await expect(page.getByText(`gardur-i-gardabae-${id}`, { exact: true })).toBeVisible()

  // The new item gets its own address, so a reload opens it again: everything comes back.
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/[0-9a-f-]{36}$/)
  await page.reload()
  await expect(
    page.getByRole('group', { name: 'Þjónusta', exact: true }).getByLabel(service),
  ).toBeChecked()
  await expect(period.getByRole('button', { name: 'Frá maí 2024', exact: true })).toBeVisible()
  await expect(period.getByRole('button', { name: 'Til ágúst 2024', exact: true })).toBeVisible()
  await expect(body.locator('strong')).toHaveText('Steyptar tröppur')
})

test('Vefstjórn flags an end before the start, and an invalid email', async ({ page }) => {
  await page.goto('/vefstjorn/projects/_new')
  await page.getByLabel('Heiti').fill(`Prófun ${tag()}`)
  const period = page.getByRole('group', { name: 'Verktími', exact: true })
  await pickMonth(period, 'Frá', 2025, 'ágúst')
  await pickMonth(period, 'Til', 2025, 'maí')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(
    period.getByText('Lok mega ekki vera á undan upphafi.', { exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/vefstjorn\/projects\/_new$/)

  // An end alone is not a period either.
  await period.getByRole('button', { name: /^Frá / }).click()
  await period.getByRole('button', { name: 'Hreinsa', exact: true }).click()
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(period.getByText('Þennan reit þarf að fylla út.', { exact: true })).toBeVisible()

  await page.goto('/vefstjorn/settings')
  await page.getByLabel('Netfang').fill('berghald.is')
  await page.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(page.getByText(/^Sláðu inn gilt netfang/)).toBeVisible()
})
