import { expect, type Page } from '@playwright/test'

/** Vefstjórn's menu. On a phone it is hidden behind a button, so it is opened first. */
export async function adminMenu(page: Page, isMobile: boolean) {
  const menu = page.getByRole('navigation', { name: 'Vefstjórn', exact: true })
  if (isMobile) {
    // Retried: a click before the page has hydrated does nothing.
    await expect(async () => {
      if (!(await menu.isVisible())) {
        await page
          .getByRole('button', { name: 'Opna valmynd', exact: true })
          .click({ timeout: 1000 })
      }
      await expect(menu).toBeVisible({ timeout: 1000 })
    }).toPass()
  }
  return menu
}
