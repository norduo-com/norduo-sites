import { expect, test } from '@playwright/test'

import { adminMenu } from './admin-menu'

test('home page renders the hero', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Við mótum lóðina þína')
  await expect(page.locator('html')).toHaveAttribute('lang', 'is')
})

test('Vefstjórn lists the content types from cms.config.ts', async ({ page, isMobile }) => {
  await page.goto('/vefstjorn')
  const nav = await adminMenu(page, isMobile)
  await expect(nav.getByRole('link', { name: 'Verkefni', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Myndasafn', exact: true })).toBeVisible()
})

test('CMS API answers health checks', async ({ request }) => {
  const res = await request.get('/api/cms/health')
  expect(await res.json()).toEqual({ ok: true, site: 'berghald' })
})
