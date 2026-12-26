import { join } from 'node:path'

import { SEED_STATES } from '@norduo/billing/seed'
import { expect, type Page, test } from '@playwright/test'

import cms from '../cms.config'
import { adminMenu } from '../e2e/admin-menu'
import { seedBilling } from '../scripts/billing-local'

/** The e2e server's local store (playwright.config.ts). */
const STATE = '.wrangler/e2e'

const PHONE = { width: 390, height: 844 }
const SIZES = { desktop: { width: 1280, height: 800 }, phone: PHONE }

// playwright.screenshots.config.ts makes it. Without one the pictures would land in the repo.
const directory = process.env.SCREENSHOTS_DIR ?? ''
if (!directory) throw new Error('SCREENSHOTS_DIR is not set; run pnpm screenshots:admin')

test.afterAll(() => {
  console.log(`Screenshots: ${directory}`)
})

/** Waits for the screen's data, photos and font, so none of them is pictured half loaded. */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('.vs-loading')).toHaveCount(0)
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images, (image) => {
        image.loading = 'eager'
        return image.decode().catch(() => undefined)
      }),
    )
    await document.fonts.ready
  })
}

/** The window as it is. */
async function picture(page: Page, name: string) {
  // Off anything just clicked, so nothing is pictured hovered.
  await page.mouse.move(0, 0)
  await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
}

/** The whole of the open screen at both widths. */
async function shoot(page: Page, name: string) {
  for (const [device, size] of Object.entries(SIZES)) {
    await page.setViewportSize(size)
    await settle(page)
    // The window grows to the screen's height: a full-page screenshot would leave the
    // sidebar, which is one window tall, ending partway down.
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) })
    await picture(page, `${name}-${device}`)
  }
}

/** A collection's first item, or the form for a new one while there is none. */
async function firstItem(page: Page, collection: string) {
  const response = await page.request.get(`/api/cms/admin/content/${collection}`)
  const [first] = (await response.json()) as { slug: string }[]
  return `${collection}/${first ? encodeURIComponent(first.slug) : '_new'}`
}

const collections = Object.keys(cms.collections)
const firstPage = Object.keys(cms.pages)[0]
const singletons = Object.entries(cms.singletons)
  .filter(([, singleton]) => !('showUnder' in singleton))
  .map(([name]) => name)

for (const path of ['', ...collections, 'pages', ...singletons, 'media']) {
  const name = path || 'overview'
  test(name, async ({ page }) => {
    await page.goto(`/vefstjorn/${path}`)
    await shoot(page, name)
  })
}

for (const collection of collections) {
  test(`${collection}: an item`, async ({ page }) => {
    await page.goto(`/vefstjorn/${await firstItem(page, collection)}`)
    await shoot(page, `${collection}-item`)

    // The same item's translation, once: every editor draws it alike.
    if (collection === collections[0]) {
      await page.setViewportSize(SIZES.desktop)
      await page.getByRole('tablist').getByRole('tab').nth(1).click()
      await shoot(page, 'translation')
    }
  })
}

test('a page', async ({ page }) => {
  await page.goto(`/vefstjorn/pages/${firstPage}`)
  await shoot(page, 'page-item')
})

test('the menu on a phone', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/vefstjorn')
  await settle(page)
  await adminMenu(page, true)
  await picture(page, 'menu-phone')
})

for (const state of SEED_STATES) {
  test(`Áskrift: ${state}`, async ({ page }) => {
    seedBilling(STATE, state)
    await page.goto('/vefstjorn/subscription')
    await shoot(page, `subscription-${state}`)
  })
}
