import { expect, test } from '@playwright/test'

// Content from seed/fixtures: the form sits on Verkefni (pages.spec.ts empties the home page).
// Locally there is no Turnstile key, so the check is skipped.

test('a visitor sends an enquiry with the service questions and lands on the thank-you page', async ({
  page,
}) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await expect(form.getByText('Reitir merktir * þarf að fylla út.', { exact: true })).toBeVisible()
  await form.getByLabel(/^Nafn/).fill('Prófun Jónsdóttir')
  await form.getByLabel(/^Sími/).fill('555 0100')
  await form.getByLabel(/^Netfang/).fill('profun@example.com')

  // Tegund verks is a row of chips, one per service; the service's own questions follow it.
  const chips = form.getByRole('group', { name: 'Tegund verks', exact: true })
  await expect(chips.getByRole('radio')).toHaveCount(4)
  await chips.getByText('Hellulögn', { exact: true }).click()
  await expect(chips.getByRole('radio', { name: 'Hellulögn', exact: true })).toBeChecked()
  await form.getByLabel('Staðsetning', { exact: true }).fill('Garðabær')
  await form.getByLabel('Áætluð stærð (m²)', { exact: true }).fill('40')
  await form.getByLabel(/^Lýsing á verki/).fill('Prufufyrirspurn úr e2e')

  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  await expect(page).toHaveURL(/\/takk-fyrir$/)
  // A client-side navigation loads the page's data from /takk-fyrir.data: it must not end in
  // the error page.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Takk fyrir fyrirspurnina')
})

test('the form is checked in the browser before anything is sent', async ({ page }) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel(/^Netfang/).fill('ekki-netfang')
  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  // Nafn, Sími, Netfang and Lýsing á verki are required.
  await expect(form.getByText('Vinsamlegast fylltu út þennan reit.', { exact: true })).toHaveCount(
    4,
  )
  await expect(page).toHaveURL('/verkefni')
})

test('the contact details come from Stillingar and the privacy note links to the privacy page', async ({
  page,
}) => {
  await page.goto('/verkefni')
  const block = page.locator('[data-block="quoteForm"]')
  // The phone number and email are the ones saved in Stillingar, not text of the block.
  await expect(block.locator('a.big')).toHaveAttribute('href', /^tel:\+354\d+$/)
  await expect(block.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:.+@/)
  await expect(
    block.getByRole('link', { name: 'persónuverndarstefnunni', exact: true }),
  ).toHaveAttribute('href', '/personuvernd')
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
  await expect(form.locator(`input[type="radio"][value="${job}"]`)).toBeChecked()

  await form.getByLabel(/^Name/).fill('Test Person')
  await form.getByLabel(/^Phone/).fill('555 0100')
  await form.getByLabel(/^Email/).fill('test@example.com')
  await form.getByLabel(/^Description of the job/).fill('An English enquiry')
  await form.getByRole('button', { name: 'Send enquiry', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/thank-you$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0)
})
