import { SEED_INVITES } from '@norduo/billing/seed'
import { expect, type Page, type Response, test } from '@playwright/test'

/*
 * The page behind an invite link, with the links in billing's seed. Nothing here changes them:
 * local billing has no Access token, so asking for a new one sends nothing.
 */

const link = (state: keyof typeof SEED_INVITES) => `/bod/${SEED_INVITES[state].token}`

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

/** What keeps the token in the path out of caches, search engines and other sites' logs. */
function expectPrivate(response: Response | null) {
  expect(response?.headers()).toMatchObject({
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex',
    'referrer-policy': 'strict-origin',
  })
}

test('a good link says who it is for and leads to Vefstjórn', async ({ page }) => {
  expectPrivate(await page.goto(link('valid')))

  await expect(heading(page, 'Þú hefur fengið boð í vefstjórn')).toBeVisible()
  const card = page.getByRole('status')
  await expect(card).toContainText('hlutverk: Ritstjóri')
  await expect(card).toContainText(SEED_INVITES.valid.email)
  await expect(card).toContainText(/Boðið gildir til \d+\. \S+\./)
  await expect(page.getByRole('link', { name: 'Opna vefstjórn', exact: true })).toHaveAttribute(
    'href',
    '/vefstjorn',
  )
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)
})

test('a link that can no longer be used says why', async ({ page }) => {
  for (const [path, title] of [
    [link('withdrawn'), 'Boðið gildir ekki lengur'],
    [link('accepted'), 'Þú ert þegar með aðgang'],
    [`/bod/${'0'.repeat(32)}`, 'Hlekkurinn er ógildur'],
    ['/bod/brotinn', 'Hlekkurinn er ógildur'],
  ] as const) {
    expectPrivate(await page.goto(path))
    await expect(heading(page, title)).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText('@')
  }
})

for (const javaScriptEnabled of [true, false]) {
  test.describe(`with JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, () => {
    test.use({ javaScriptEnabled })

    test('an expired link posts for a new one, and says when none went out', async ({ page }) => {
      await page.goto(link('expired'))
      await expect(heading(page, 'Boðið er útrunnið')).toBeVisible()
      await expect(page.getByRole('main')).not.toContainText('@')
      // A hydrated page disables the button on submit; wait for it before pressing.
      await page.waitForLoadState('networkidle')

      const posted = page.waitForResponse((res) => res.request().method() === 'POST')
      await page.getByRole('button', { name: 'Senda mér nýtt boð', exact: true }).click()
      const response = await posted

      expect(response.status()).toBe(200)
      expectPrivate(response)
      await expect(page.getByRole('alert')).toContainText('Ekki tókst að senda nýtt boð.')
      await expect(heading(page, 'Boðið er útrunnið')).toBeVisible()
    })
  })
}
