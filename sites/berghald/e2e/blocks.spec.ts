import { expect, type Locator, type Page, test } from '@playwright/test'

// Every block works on every page. The 404 page stands in for "a page the block wasn't built
// for": it allows all the common blocks, and no other spec depends on its blocks.

/** Uploads a small WebP master drawn in the browser, as Vefstjórn would. */
async function uploadPhoto(page: Page, filename: string): Promise<string> {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 240
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.fillStyle = '#2d6a4f'
    ctx.fillRect(0, 0, 320, 240)
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/webp', 0.9)
    })
    if (!blob) throw new Error('no blob')
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  const res = await page.request.post('/api/cms/admin/media', {
    multipart: { file: { name: filename, mimeType: 'image/webp', buffer: Buffer.from(bytes) } },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

const paragraph = (text: string) => [{ type: 'p', children: [{ text }] }]

test('every block draws on a page it was not built for, in both languages', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'edits the shared 404 page')
  await page.goto('/')
  const photo = await uploadPhoto(page, `blokk-${crypto.randomUUID().slice(0, 8)}.webp`)

  const url = '/api/cms/admin/content/pages/notFound'
  const original = (await (await page.request.get(`${url}?locale=is`)).json()) as {
    data: Record<string, unknown>
  }
  const put = async (data: Record<string, unknown>) => {
    const res = await page.request.put(url, { data: { locale: 'is', data } })
    expect(res.ok()).toBe(true)
  }
  const save = (blocks: unknown[]) => put({ ...original.data, blocks })
  await page.goto('/en/nope')
  const before = await page.locator('[data-block]').count()

  try {
    await save([
      {
        type: 'intro',
        data: { body: paragraph('Prufutexti'), button: { label: 'Um okkur', link: '/um-okkur' } },
      },
      {
        type: 'feature',
        data: {
          heading: 'Kranabíllinn',
          image: { mediaId: photo },
          buttons: [{ label: 'Sjá verkefnin', link: '/verkefni' }],
        },
      },
      {
        type: 'story',
        data: { heading: 'Sagan', button: { label: 'Þjónusta', link: '/thjonusta' } },
      },
      { type: 'values', data: { heading: 'Gildin', items: [{ title: 'Vandað' }] } },
      { type: 'team', data: { heading: 'Fólkið' } },
      { type: 'equipment', data: { heading: 'Tækin' } },
      { type: 'servicesCarousel', data: { heading: 'Þjónustan' } },
      { type: 'recentProjects', data: { heading: 'Verkin' } },
      { type: 'text', data: { heading: 'Vafrakökur', body: paragraph('Fyrri') } },
      { type: 'text', data: { heading: 'Vafrakökur', body: paragraph('Seinni') } },
    ])

    await page.goto('/thetta-er-ekki-til')
    const block = (type: string) => page.locator(`[data-block="${type}"]`)
    for (const type of [
      'intro',
      'feature',
      'story',
      'values',
      'team',
      'equipment',
      'servicesCarousel',
      'recentProjects',
    ]) {
      await expect(block(type)).toBeVisible()
    }
    // The photo comes from the block's own field, on any page.
    await expect(block('feature').locator(`img[src*="${photo}"]`)).toHaveCount(1)
    await expect(block('feature').getByRole('link', { name: /Sjá verkefnin/ })).toHaveAttribute(
      'href',
      '/verkefni',
    )
    await expect(block('team').getByRole('heading', { name: /Prufa Prófsdóttir/ })).toBeVisible()
    expect(await page.content()).not.toContain('555 0102')
    await expect(block('equipment').getByRole('heading', { name: /Prufukranabíll/ })).toBeVisible()
    await expect(block('servicesCarousel').getByRole('link', { name: /Hellulögn/ })).toBeVisible()
    await expect(
      block('recentProjects').getByRole('link', { name: /Prufugarður í Garðabæ/ }),
    ).toBeVisible()
    // Two blocks with the same heading never share an id.
    const ids = (sections: Locator) => sections.evaluateAll((els) => els.map((el) => el.id))
    expect(await ids(block('text'))).toEqual(['vafrakokur', 'vafrakokur-2'])

    // The links of an English page go to its English pages.
    await page.goto('/en/nope')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(block('intro').getByRole('link')).toHaveAttribute('href', '/en/about')
    await expect(block('feature').getByRole('link', { name: /Sjá verkefnin/ })).toHaveAttribute(
      'href',
      '/en/projects',
    )
    await expect(block('feature').locator(`img[src*="${photo}"]`)).toHaveCount(1)
    await expect(block('story').getByRole('link')).toHaveAttribute('href', '/en/services')
    await expect(block('servicesCarousel').locator('.scard').first()).toHaveAttribute(
      'href',
      /^\/en\/services#/,
    )
    await expect(block('recentProjects').locator('.pc').first()).toHaveAttribute(
      'href',
      /^\/en\/projects\/.+/,
    )
    await expect(block('team').getByRole('listitem')).toHaveCount(2)
  } finally {
    // Back to the page as it was, in both languages (the English row is rebuilt after a save).
    await put(original.data)
    await expect(async () => {
      await page.goto('/en/nope')
      await expect(page.locator('[data-block]')).toHaveCount(before)
    }).toPass()
  }
})
