import { expect, test } from '@playwright/test'

// Content from seed/fixtures: the form sits on Verkefni (pages.spec.ts empties the home page).
// Locally there is no Turnstile key, so the check is skipped.

test('a visitor sends an enquiry with the service questions and lands on the thank-you page', async ({
  page,
}) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel('Nafn', { exact: true }).fill('Prófun Jónsdóttir')
  await form.getByLabel('Netfang', { exact: true }).fill('profun@example.com')

  // A service's own questions appear once it is chosen.
  await expect(form.getByTestId('questions')).toHaveCount(0)
  await form.getByLabel('Hvað vantar þig?').selectOption({ label: 'Hellulögn' })
  await form.getByLabel('Stærð svæðis (m²)').fill('40')
  await form.getByLabel('Hvernig er svæðið núna?').selectOption('lawn')
  await form.getByLabel('Segðu okkur frá verkinu').fill('Prufufyrirspurn úr e2e')

  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  await expect(page).toHaveURL(/\/takk-fyrir$/)
})

test('the form is checked in the browser before anything is sent', async ({ page }) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel('Netfang', { exact: true }).fill('ekki-netfang')
  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  await expect(form.getByText('Athugaðu þennan reit.', { exact: true })).toHaveCount(3)
  await expect(page).toHaveURL('/verkefni')
})

test('?job= picks the service, and the English form sends to the English thank-you page', async ({
  page,
}) => {
  await page.goto('/en/services')
  // The link on a service's card, not the one in the header.
  const href = await page
    .getByRole('article')
    .first()
    .getByRole('link', { name: 'Get a quote', exact: true })
    .getAttribute('href')
  // The link goes to the home page; the same ?job= works on any page with the form.
  const job = new URL(href ?? '/', 'http://localhost').searchParams.get('job') ?? ''
  expect(job).not.toBe('')
  await page.goto(`/en/projects?job=${job}`)
  const form = page.locator('[data-block="quoteForm"] form')
  await expect(form.getByLabel('What do you need?')).not.toHaveValue('')

  await form.getByLabel('Name', { exact: true }).fill('Test Person')
  await form.getByLabel('Email', { exact: true }).fill('test@example.com')
  await form.getByLabel('Tell us about the job').fill('An English enquiry')
  await form.getByRole('button', { name: 'Send enquiry', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/thank-you$/)
})
