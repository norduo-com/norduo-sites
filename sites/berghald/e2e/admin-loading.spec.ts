import { expect, type Page, test } from '@playwright/test'

/** Holds the list request back until `release()` is called, so the loading state can be seen. */
async function holdProjects(page: Page) {
  let open: (() => void) | undefined
  const gate = new Promise<void>((resolve) => {
    open = resolve
  })
  const release = () => open?.()
  await page.route('**/api/cms/admin/content/projects', async (route) => {
    await gate
    await route.continue()
  })
  return release
}

test('a loading list shows a labelled spinner that keeps its room', async ({ page }) => {
  const release = await holdProjects(page)
  await page.goto('/vefstjorn/projects')

  const loading = page.getByRole('status').filter({ hasText: /^Hleður…$/ })
  await expect(loading).toBeVisible()
  const box = await loading.boundingBox()
  expect(box?.height).toBeGreaterThanOrEqual(380)

  release()
  await expect(loading).toBeHidden()
  await expect(page.getByRole('row').nth(1)).toBeVisible()
})

test('the spinner stands still and shows its text under reduced motion', async ({ page }) => {
  const release = await holdProjects(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/vefstjorn/projects')

  const loading = page.getByRole('status').filter({ hasText: /^Hleður…$/ })
  await expect(loading).toBeVisible()
  await expect(loading.getByText('Hleður…', { exact: true })).toBeVisible()
  const animation = await loading
    .locator('.vs-spinner')
    .evaluate((el) => getComputedStyle(el).animationName)
  expect(animation).toBe('none')
  release()
})

test('the spinner turns when motion is allowed', async ({ page }) => {
  const release = await holdProjects(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/vefstjorn/projects')

  const spinner = page
    .getByRole('status')
    .filter({ hasText: /^Hleður…$/ })
    .locator('.vs-spinner')
  await expect(spinner).toBeVisible()
  const animation = await spinner.evaluate((el) => getComputedStyle(el).animationName)
  expect(animation).toBe('vs-spin')
  release()
})
