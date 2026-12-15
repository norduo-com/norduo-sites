import { expect, test } from '@playwright/test'

import { adminMenu } from './admin-menu'

test('the menu marks the screen you are on', async ({ page, isMobile }) => {
  await page.goto('/vefstjorn/media')
  const menu = await adminMenu(page, isMobile)
  await expect(menu.getByRole('link', { name: 'Myndasafn', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(menu.getByRole('link', { name: 'Yfirlit', exact: true })).not.toHaveAttribute(
    'aria-current',
  )
})

test('on a phone the menu fills the screen and Escape closes it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a wide window always shows the menu')
  await page.goto('/vefstjorn')
  const nav = page.getByRole('navigation', { name: 'Vefstjórn', exact: true })
  const opener = page.getByRole('button', { name: 'Opna valmynd', exact: true })
  await expect(opener).toBeVisible()
  await expect(nav).toBeHidden()

  await adminMenu(page, isMobile)
  await expect(page.getByRole('button', { name: 'Loka valmynd', exact: true })).toBeFocused()
  // Polled: it drops in from above.
  const viewport = page.viewportSize()
  await expect
    .poll(() => page.locator('.vs-side').boundingBox())
    .toMatchObject({ y: 0, ...viewport })
  await page.keyboard.press('Escape')
  await expect(nav).toBeHidden()
  await expect(opener).toBeFocused()
})
