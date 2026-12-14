import { expect, test } from '@playwright/test'

test('Icelandic pages sit at the root and English ones under /en', async ({ page }) => {
  await page.goto('/thjonusta')
  await expect(page.locator('html')).toHaveAttribute('lang', 'is')
  const nav = page.getByRole('navigation', { name: 'Aðalvalmynd', exact: true })
  await expect(nav.getByRole('link', { name: 'In English', exact: true })).toHaveAttribute(
    'href',
    '/en/services',
  )

  await page.goto('/en/services')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(
    page
      .getByRole('navigation', { name: 'Main menu', exact: true })
      .getByRole('link', { name: 'Á íslensku', exact: true }),
  ).toHaveAttribute('href', '/thjonusta')
})

test('the language switch is a plain link that keeps the query', async ({ page }) => {
  await page.goto('/verkefni?forskodun=abc')
  await page.getByRole('link', { name: 'In English', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/projects\?forskodun=abc$/)
  await page.getByRole('link', { name: 'Á íslensku', exact: true }).click()
  await expect(page).toHaveURL(/\/verkefni\?forskodun=abc$/)
})

test('the home page links to itself in both languages', async ({ page }) => {
  await page.goto('/en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  const origin = new URL(page.url()).origin
  const link = (hreflang: string) => page.locator(`link[rel="alternate"][hreflang="${hreflang}"]`)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/en`)
  await expect(link('is')).toHaveAttribute('href', `${origin}/`)
  await expect(link('en')).toHaveAttribute('href', `${origin}/en`)
  await expect(link('x-default')).toHaveAttribute('href', `${origin}/`)
})

test('every host but berghald.is sends noindex', async ({ request }) => {
  for (const path of ['/', '/en/projects', '/sitemap.xml', '/llms.txt']) {
    const res = await request.get(path)
    expect(res.headers()['x-robots-tag']).toBe('noindex')
  }
})

test('the sitemap lists both languages with alternates', async ({ request }) => {
  const res = await request.get('/sitemap.xml')
  expect(res.headers()['content-type']).toContain('application/xml')
  const xml = await res.text()
  expect(xml).toMatch(/<loc>[^<]+\/en\/about<\/loc>/)
  expect(xml).toMatch(/hreflang="is" href="[^"]+\/um-okkur"/)
  expect(xml).not.toContain('takk-fyrir')
})

test('English pages show the English text, or the Icelandic until it is translated', async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'edits the shared about page')
  const save = (locale: string, data: Record<string, unknown>) =>
    request.put('/api/cms/admin/content/pages/about', { data: { locale, data } })
  // Keep the seeded blocks: other tests read them in parallel.
  const stored = await request.get('/api/cms/admin/content/pages/about?locale=is')
  const { blocks } = ((await stored.json()) as { data: { blocks?: unknown } }).data
  expect(
    (await save('is', { title: 'Um okkur', heading: 'Fjölskyldufyrirtæki', blocks })).ok(),
  ).toBe(true)
  expect((await save('en', { title: 'About Berghald' })).ok()).toBe(true)

  await page.goto('/en/about')
  // The fake translator (e2e) writes "[en] <Icelandic>"; before it runs, the Icelandic shows.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fjölskyldufyrirtæki')
  // Menu labels are each page's title.
  await expect(
    page.getByRole('link', { name: 'About Berghald', exact: true }).first(),
  ).toHaveAttribute('href', '/en/about')
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the menu folds into a button on phones and still opens', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'phone layout')
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Aðalvalmynd', exact: true })
    const projects = nav.getByRole('link', { name: 'Verkefni', exact: true })
    await expect(projects).toBeHidden()
    await nav.getByRole('button', { name: 'Valmynd', exact: true }).click()
    await expect(projects).toBeVisible()
    await nav.getByRole('button', { name: 'Loka valmynd', exact: true }).click()
    await expect(projects).toBeHidden()

    // The quote link points into this same page, and must still get the menu out of the way.
    await nav.getByRole('button', { name: 'Valmynd', exact: true }).click()
    await nav.getByRole('dialog').getByRole('link', { name: 'Fáðu tilboð', exact: true }).click()
    await expect(page).toHaveURL(/#tilbod$/)
    await expect(projects).toBeHidden()
  })
})

test('the Norduo credit has a small gap below it on desktop and clears the bottom bar on mobile', async ({
  page,
}) => {
  const credit = page.getByRole('link', { name: /Hannað og smíðað af/ })
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto('/thjonusta')
    await credit.scrollIntoViewIfNeeded()
    // Measured from the logo inside the link: the link itself carries the bottom padding.
    const gap = await page.evaluate(() => {
      const logo = document.querySelector('img[src="/norduo.svg"]')
      if (!logo) return -1
      return document.documentElement.scrollHeight - logo.getBoundingClientRect().bottom - scrollY
    })
    if (width >= 768) expect(gap).toBeLessThan(64)
    else expect(gap).toBeGreaterThanOrEqual(80)
  }
})
