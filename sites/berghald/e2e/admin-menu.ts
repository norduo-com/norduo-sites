import { expect, type Page } from '@playwright/test'

/**
 * The button that opens the menu on a phone. Its name ends with what needs attention, if
 * anything does, and other specs change the billing data that decides it.
 */
export const menuButton = (page: Page) => page.getByRole('button', { name: /^Opna valmynd/ })

/** Vefstjórn's menu. On a phone it is hidden behind a button, so it is opened first. */
export async function adminMenu(page: Page, isMobile: boolean) {
  const menu = page.getByRole('navigation', { name: 'Vefstjórn', exact: true })
  if (isMobile) {
    // Retried: a click before the page has hydrated does nothing.
    await expect(async () => {
      if (!(await menu.isVisible())) {
        await menuButton(page).click({ timeout: 1000 })
      }
      await expect(menu).toBeVisible({ timeout: 1000 })
    }).toPass()
  }
  return menu
}
