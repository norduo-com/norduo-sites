import { expect, type Page, test } from '@playwright/test'

/** The phone and tablet menu (SiteMenu). The sizes are set per test. */
test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'touch layouts')
  // The 3D hero draws in software here and starves the page on a busy machine, so presses and
  // animations time out. Its poster stays; home.spec tests the scene.
  await page.route('**/hero-scene-*.js', (route) => route.abort())
})

const opener = (page: Page) => page.getByRole('button', { name: 'Valmynd', exact: true })
const menu = (page: Page) => page.getByRole('dialog', { name: 'Valmynd', exact: true })
const closer = (page: Page) => menu(page).getByRole('button', { name: 'Loka valmynd', exact: true })
const link = (page: Page, name: string) => menu(page).getByRole('link', { name, exact: true })
const pageOverflow = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).overflowY)

/** Opens the menu once the page has hydrated; before that the button opens a plain popover. */
async function open(page: Page, path = '/') {
  await page.goto(path, { waitUntil: 'networkidle' })
  await opener(page).click()
  await expect(menu(page)).toBeVisible()
}

for (const [name, width, height] of [
  ['a phone', 390, 844],
  ['a tablet upright', 820, 1180],
  ['a tablet on its side', 1080, 810],
] as const) {
  test(`on ${name} the menu covers the screen and Escape closes it`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page)

    // All of the screen, though the button sits in a header box that clips and scales.
    expect(await menu(page).boundingBox()).toEqual({ x: 0, y: 0, width, height })
    await expect(closer(page)).toBeFocused()
    expect(await pageOverflow(page)).toBe('hidden')
    for (const label of ['Forsíða', 'Þjónusta', 'Verkefni', 'Um okkur', 'Fáðu tilboð']) {
      await expect(link(page, label)).toBeInViewport()
    }
    await expect(menu(page).locator('a[href^="tel:"]')).toBeInViewport()

    await page.keyboard.press('Escape')
    await expect(menu(page)).toBeHidden()
    await expect(opener(page)).toBeFocused()
    expect(await pageOverflow(page)).not.toBe('hidden')
  })
}

/** pages.spec empties the home page while it runs, so bring a target if the form is gone. */
const ensureQuoteTarget = (page: Page) =>
  page.evaluate(() => {
    if (document.getElementById('tilbod')) return
    const target = Object.assign(document.createElement('div'), { id: 'tilbod' })
    target.style.height = '100vh'
    document.body.appendChild(target)
  })

/** Opens the menu while the scripts are held back, then lets the page hydrate. */
async function openBeforeHydration(page: Page) {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = () => {
      resolve()
    }
  })
  await page.route('**/*.js', async (route) => {
    await held
    // Not `continue`, which would skip the hero's abort above.
    await route.fallback()
  })
  await page.goto('/', { waitUntil: 'commit' })
  await opener(page).click()
  await expect(menu(page)).toBeVisible()
  release()
  // The quote link becomes a jump within the page once hydrated. All the scripts load after
  // the release, which takes more than the default 5 s on a busy machine.
  await expect(link(page, 'Fáðu tilboð')).toHaveAttribute('href', '/#tilbod', { timeout: 15_000 })
}

test('a link to a place on the same page closes the menu and goes there', async ({ page }) => {
  await open(page)
  await ensureQuoteTarget(page)
  await link(page, 'Fáðu tilboð').click()
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('#tilbod')).toBeInViewport()
  // Focus goes along, rather than back to the menu button at the top.
  await expect(page.locator('#tilbod')).toBeFocused()
})

test('a menu opened before the page has hydrated still closes with its button', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openBeforeHydration(page)
  // The popover isn't modal, so the keyboard can get back to the button behind it.
  await opener(page).press('Enter')
  await expect(menu(page)).toBeHidden()
  expect(errors).toEqual([])
})

test('a link used in a menu opened before hydration does not steer a later close', async ({
  page,
}) => {
  await openBeforeHydration(page)
  await ensureQuoteTarget(page)
  await link(page, 'Fáðu tilboð').click()
  await expect(menu(page)).toBeHidden()

  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await opener(page).click()
  await expect(closer(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu(page)).toBeHidden()
  await expect(opener(page)).toBeFocused()
})

test('a link to another page goes there with the menu closed', async ({ page }) => {
  await open(page)
  await link(page, 'Verkefni').click()
  await expect(page).toHaveURL(/\/verkefni$/)
  await expect(menu(page)).toBeHidden()
})

test('turning a tablet so the header shows its links closes the menu', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page)
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(menu(page)).toBeHidden()
  await expect(opener(page)).toBeHidden()
  expect(await pageOverflow(page)).not.toBe('hidden')
})

test('on a phone on its side the whole menu can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await open(page)
  const phone = menu(page).locator('a[href^="tel:"]')
  await phone.scrollIntoViewIfNeeded()
  await expect(phone).toBeInViewport()
})

test('with reduced motion nothing in the menu moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  expect(await menu(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await closer(page).click()
  await expect(menu(page)).toBeHidden()
})

test('the English menu has English labels', async ({ page }) => {
  await page.goto('/en', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  const english = page.getByRole('dialog', { name: 'Menu', exact: true })
  await expect(english.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute(
    'href',
    '/en',
  )
  await expect(english.getByRole('link', { name: 'Get a quote', exact: true })).toBeVisible()
  await english.getByRole('button', { name: 'Close menu', exact: true }).click()
  await expect(english).toBeHidden()
})
