import { expect, type Locator, type Page } from '@playwright/test'

/** What the specs of Vefstjórn share. */

/** A name no other test uses: a run's tests share one server and see what each other writes. */
export const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

/**
 * The save button on show in `scope`, a page or a card. By class, since its name changes as it
 * works (Vista, Vistar…, Vistað). Eyða shares the class for its animation, so it is left out.
 */
export const saveButton = (scope: Page | Locator) =>
  scope.locator('button.vs-save:not(.vs-save-delete):visible')

/**
 * The line a save reports in, beside its button: empty, "Vistað" or why it failed. A loading
 * spinner and the closed site's banner are status regions too, and never answer here.
 */
export const saveStatus = (scope: Page | Locator) => saveButton(scope).locator('~ [role="status"]')

/** Waits until the save in `scope` has gone through. */
export async function expectSaved(scope: Page | Locator, options?: { timeout: number }) {
  await expect(saveStatus(scope)).toHaveText('Vistað', options)
}

/**
 * Clicks `opener` and checks that `card` keeps its height once `opened` is on show: a panel,
 * menu or picker floats over the page (packages/cms/DESIGN.md).
 */
export async function openKeepingHeight(card: Locator, opener: Locator, opened: Locator) {
  await card.scrollIntoViewIfNeeded()
  const closed = await card.boundingBox()
  if (!closed) throw new Error('The card is not on the page')
  await opener.click()
  await expect(opened).toBeVisible()
  expect((await card.boundingBox())?.height).toBe(closed.height)
}
