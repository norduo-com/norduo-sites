import { expect, type Page, test } from '@playwright/test'

// The cookie bar (issue #108). Every other spec starts with a stored choice (playwright.config.ts);
// these start as a first-time visitor.
test.use({ storageState: { cookies: [], origins: [] } })

const BAR = { name: 'Vafrakökur', exact: true } as const
const FIRST_SHOW_MS = 15_000
const SETTINGS = { name: 'Vafraköku stillingar', exact: true } as const

async function consentCookie(page: Page) {
  const cookies = await page.context().cookies()
  return cookies.find((c) => c.name === 'berghald_samthykki')
}

test('the server renders no cookie bar, and it shows itself after load', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/')).text()
  expect(html).not.toContain('role="dialog"')
  await page.goto('/')
  const bar = page.getByRole('dialog', BAR)
  // After hydration plus 1.2 s; the home page's 3D hero can starve hydration on a busy runner.
  await expect(bar).toBeVisible({ timeout: FIRST_SHOW_MS })
  // An opaque white card, not text over the page, and it scrolls within the screen.
  await expect(bar).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(bar).toHaveCSS('overscroll-behavior-y', 'contain')
  const reject = bar.getByRole('button', { name: 'Hafna', exact: true })
  const accept = bar.getByRole('button', { name: 'Samþykkja', exact: true })
  await expect(reject).toBeVisible()
  await expect(accept).toBeVisible()
  // Equally prominent: same size, same colours.
  const look = (el: Element) => {
    const { width, height, backgroundColor, color, fontWeight } = getComputedStyle(el)
    return { width, height, backgroundColor, color, fontWeight }
  }
  expect(await reject.evaluate(look)).toEqual(await accept.evaluate(look))
  await expect(bar.getByRole('link', { name: 'Nánar um vafrakökur', exact: true })).toHaveAttribute(
    'href',
    '/vafrakokur',
  )
  // No choice yet: nothing is stored.
  expect(await consentCookie(page)).toBeUndefined()
})

test('accepting stores the choice for 12 months and the bar stays away', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Samþykkja', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const cookie = await consentCookie(page)
  expect(cookie?.value).toBe('all')
  const year = 60 * 60 * 24 * 365
  expect(cookie?.expires ?? 0).toBeGreaterThan(Date.now() / 1000 + year - 120)
  expect(cookie?.expires ?? 0).toBeLessThan(Date.now() / 1000 + year + 120)
  await page.reload()
  await page.waitForTimeout(1600)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('rejecting stores necessary only', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('necessary')
})

test('the footer link reopens the settings and a changed choice is saved', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  // The bar has a "Vafraköku stillingar" button too while it is open, so the link is the footer's.
  const link = page.locator('footer').getByRole('button', SETTINGS)
  await expect(link).toHaveCSS('cursor', 'pointer')
  await link.click()
  const bar = page.getByRole('dialog', BAR)
  await expect(bar).toBeFocused()
  const statistics = bar.getByRole('switch', { name: 'Tölfræði', exact: true })
  await expect(statistics).toHaveAttribute('aria-checked', 'false')
  // The necessary row is a title and a status, with nothing to switch.
  await expect(bar.getByText('Nauðsynlegar vafrakökur', { exact: true })).toBeVisible()
  await expect(bar.getByText('Alltaf virkar', { exact: true })).toBeVisible()
  await expect(bar.getByText(/Geymir val þitt/)).toHaveCount(0)
  await expect(bar.getByRole('switch')).toHaveCount(1)
  // "Vista" is the only button besides the switch.
  await expect(bar.getByRole('button')).toHaveText(['Vista'])
  await statistics.click()
  await bar.getByRole('button', { name: 'Vista', exact: true }).click()
  await expect(bar).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('all')
  // Focus goes back to the link that opened it.
  await expect(link).toBeFocused()
})

test('Esc closes a reopened bar without changing the choice', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Samþykkja', exact: true }).click()
  await page.locator('footer').getByRole('button', SETTINGS).click()
  await expect(page.getByRole('dialog', BAR)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await consentCookie(page))?.value).toBe('all')
})

test('the button on the cookies page opens the settings', async ({ page }) => {
  await page.goto('/vafrakokur')
  const button = page.getByRole('main').getByRole('button', SETTINGS)
  await expect(button).toHaveCSS('cursor', 'pointer')
  await button.click()
  const bar = page.getByRole('dialog', BAR)
  await expect(bar.getByRole('switch', { name: 'Tölfræði', exact: true })).toBeVisible()
})

for (const [from, path, opener] of [
  ['the footer link', '/', 'footer'],
  ['the cookies page button', '/vafrakokur', 'main'],
] as const) {
  test(`consent can be withdrawn from ${from}`, async ({ page }) => {
    await page.goto(path)
    await page.getByRole('button', { name: 'Samþykkja', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.locator(opener).getByRole('button', SETTINGS).click()
    const bar = page.getByRole('dialog', BAR)
    const statistics = bar.getByRole('switch', { name: 'Tölfræði', exact: true })
    await expect(statistics).toHaveAttribute('aria-checked', 'true')
    await statistics.click()
    await bar.getByRole('button', { name: 'Vista', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await consentCookie(page))?.value).toBe('necessary')
  })
}

test('the cookies page says what the consent cookie is for, in both languages', async ({
  page,
}) => {
  for (const [path, purpose] of [
    ['/vafrakokur', 'Vistar val þitt um vafrakökur'],
    ['/en/cookies', 'Stores your cookie choice'],
  ] as const) {
    await page.goto(path)
    const row = page.getByRole('row').filter({ hasText: /berghald_samthykki/ })
    await expect(row.getByRole('cell', { name: purpose, exact: true })).toBeVisible()
  }
})

test('on a short screen the open settings stay inside it and scroll', async ({ page }) => {
  // A small phone on its side.
  await page.setViewportSize({ width: 568, height: 320 })
  // No slide-in, so the box isn't measured mid-animation.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await page.locator('footer').getByRole('button', SETTINGS).click()
  const bar = page.getByRole('dialog', BAR)
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('switch', { name: 'Tölfræði', exact: true })).toBeVisible()
  const box = await bar.boundingBox()
  expect(box?.y).toBeGreaterThanOrEqual(0)
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(320)
  // It is taller than the screen, so it scrolls: the title at the top and the button at the bottom
  // can both be reached.
  expect(await bar.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await bar.getByRole('heading', { name: 'Vafrakökur', exact: true }).scrollIntoViewIfNeeded()
  await expect(bar.getByRole('heading', { name: 'Vafrakökur', exact: true })).toBeInViewport()
  await bar.getByRole('button', { name: 'Vista', exact: true }).scrollIntoViewIfNeeded()
  await expect(bar.getByRole('button', { name: 'Vista', exact: true })).toBeInViewport()
})

test('the switch keeps its knob inside the track: left when off, right when on', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await page.locator('footer').getByRole('button', SETTINGS).click()
  const track = page.getByRole('switch', { name: 'Tölfræði', exact: true })
  const knob = track.locator('span')
  const knobSide = async () => {
    const t = await track.boundingBox()
    const k = await knob.boundingBox()
    if (!t || !k) throw new Error('switch not rendered')
    const inside = k.x >= t.x && k.x + k.width <= t.x + t.width
    const insideY = k.y >= t.y && k.y + k.height <= t.y + t.height
    if (!inside || !insideY) return 'outside'
    return k.x + k.width / 2 < t.x + t.width / 2 ? 'left' : 'right'
  }
  // A small switch, not a tall one.
  expect((await track.boundingBox())?.height).toBeLessThanOrEqual(28)
  await expect.poll(knobSide).toBe('left')
  await track.click()
  await expect.poll(knobSide).toBe('right')
  await track.click()
  await expect.poll(knobSide).toBe('left')
})

test('the bar animates out before it unmounts, and not under reduced motion', async ({ page }) => {
  await page.goto('/')
  const bar = page.getByRole('dialog', BAR)
  await expect(bar).toBeVisible({ timeout: FIRST_SHOW_MS })
  await expect(bar).toHaveAttribute('data-state', 'open')
  const reject = page.getByRole('button', { name: 'Hafna', exact: true })
  await expect(reject).toHaveCSS('cursor', 'pointer')
  // Recorded inside the page the moment the state changes, so a busy runner can't miss the 300 ms
  // exit: the bar is still mounted then, playing its exit animation.
  const exit = await bar.evaluate(
    (el) =>
      new Promise((resolve) => {
        new MutationObserver((_, observer) => {
          observer.disconnect()
          resolve({
            state: el.getAttribute('data-state'),
            mounted: el.isConnected,
            animation: getComputedStyle(el).animationName,
          })
        }).observe(el, { attributeFilter: ['data-state'] })
        const buttons = [...el.querySelectorAll('button')]
        buttons.find((b) => b.textContent === 'Hafna')?.click()
      }),
  )
  expect(exit).toEqual({ state: 'closed', mounted: true, animation: 'cookie-out' })
  await expect(bar).toHaveCount(0)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('footer').getByRole('button', SETTINGS).click()
  await expect(bar).toHaveCSS('animation-name', 'none')
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
})

test('the bar and the footer link are in English under /en', async ({ page }) => {
  await page.goto('/en')
  const bar = page.getByRole('dialog', { name: 'Cookies', exact: true })
  await expect(bar).toBeVisible({ timeout: FIRST_SHOW_MS })
  await expect(bar.getByRole('button', { name: 'Accept', exact: true })).toBeVisible()
  await bar.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(
    page.locator('footer').getByRole('button', { name: 'Cookie settings', exact: true }),
  ).toBeVisible()
})

test('nothing from Google is requested before or after rejecting', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto('/')
  await page.getByRole('button', { name: 'Hafna', exact: true }).click()
  await page.waitForTimeout(500)
  expect(requests.filter((u) => u.includes('google'))).toEqual([])
})
