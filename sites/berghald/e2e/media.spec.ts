import { expect, type Page, test } from '@playwright/test'

/** The local D1 persists between runs, so every name is one no other run uses. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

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

async function createItem(page: Page, type: string, data: Record<string, unknown>) {
  const res = await page.request.post(`/api/cms/admin/content/${type}`, {
    data: { status: 'published', data },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { slug: string }).slug
}

const card = (page: Page, filename: string) => page.getByRole('listitem', { name: filename })

test('a photo in an image() field cannot be deleted until it is replaced', async ({ page }) => {
  await page.goto('/vefstjorn/media')
  const filename = `${unique('krani')}.webp`
  const name = unique('Kranabíll')
  const id = await uploadPhoto(page, filename)
  const slug = await createItem(page, 'equipment', { name, photo: { mediaId: id } })

  await page.reload()
  const photo = card(page, filename)
  await expect(photo).toContainText('Notuð í: Tæki')
  await photo.getByRole('button', { name: 'Eyða', exact: true }).click()
  const alert = photo.getByRole('alert')
  await expect(alert).toContainText('Ekki er hægt að eyða myndinni')
  await expect(alert.getByRole('link', { name: `Tæki: ${name}`, exact: true })).toHaveAttribute(
    'href',
    `/vefstjorn/equipment/${slug}`,
  )
  await expect(photo.getByRole('button', { name: 'Já, eyða', exact: true })).toHaveCount(0)

  // The API refuses too, even when asked to clear galleries.
  const res = await page.request.delete(`/api/cms/admin/media/${id}?galleries=remove`)
  expect(res.status()).toBe(409)
  await page.reload()
  await expect(card(page, filename)).toBeVisible()
})

test('a photo in a gallery is removed from it after confirming', async ({ page }) => {
  await page.goto('/vefstjorn/media')
  const filename = `${unique('gardur')}.webp`
  const keep = await uploadPhoto(page, `${unique('annad')}.webp`)
  const id = await uploadPhoto(page, filename)
  const title = unique('Garður')
  const slug = await createItem(page, 'projects', {
    title,
    photos: [
      { kind: 'image', mediaId: id },
      { kind: 'image', mediaId: keep },
    ],
  })

  await page.reload()
  const photo = card(page, filename)
  await expect(photo).toContainText('Notuð í: Verkefni')
  await photo.getByRole('button', { name: 'Eyða', exact: true }).click()
  const alert = photo.getByRole('alert')
  await expect(alert).toContainText('Myndin verður tekin úr myndaröðum')
  await expect(alert.getByRole('link', { name: `Verkefni: ${title}`, exact: true })).toBeVisible()
  await alert.getByRole('button', { name: 'Já, eyða', exact: true }).click()
  await expect(card(page, filename)).toHaveCount(0)

  const project = await page.request.get(`/api/cms/admin/content/projects/${slug}`)
  const { data } = (await project.json()) as { data: { photos: { mediaId: string }[] } }
  expect(data.photos).toEqual([{ kind: 'image', mediaId: keep }])
  await page.reload()
  await expect(card(page, filename)).toHaveCount(0)
})

test('alt text is saved once and the Án lýsingar filter follows it', async ({ page }) => {
  await page.goto('/vefstjorn/media')
  const filename = `${unique('steinn')}.webp`
  await uploadPhoto(page, filename)
  await page.reload()
  const filter = page.getByLabel('Sýna')

  await filter.selectOption({ label: 'Án lýsingar' })
  const photo = card(page, filename)
  await expect(photo).toBeVisible()
  await expect(photo).toContainText('Ónotaðar')
  await expect(photo.getByText('0/125', { exact: true })).toBeVisible()
  await photo.getByLabel('Lýsing').fill('Hlaðinn steinveggur')
  await expect(photo.getByText('19/125', { exact: true })).toBeVisible()
  // Screen readers get words rather than "19 slash 125".
  await expect(photo.getByLabel('Lýsing')).toHaveAccessibleDescription('Stafir notaðir: 19 af 125')
  await photo.getByRole('button', { name: 'Vista lýsingu', exact: true }).click()
  // It has a description now, so it leaves this filter.
  await expect(card(page, filename)).toHaveCount(0)

  await filter.selectOption({ label: 'Ónotaðar' })
  await expect(card(page, filename)).toBeVisible()
  await page.reload()
  await expect(card(page, filename).getByLabel('Lýsing')).toHaveValue('Hlaðinn steinveggur')

  // Under a filter it stays in, the button says Vistað until the text is edited again.
  await filter.selectOption({ label: 'Ónotaðar' })
  const saved = card(page, filename)
  const save = saved.locator('button.vs-save')
  const width = (await save.boundingBox())?.width
  await saved.getByLabel('Lýsing').fill('Hlaðinn veggur')
  await save.click()
  await expect(save).toHaveAccessibleName('Vistað')
  await expect(saved.getByRole('status')).toHaveText('Vistað')
  expect((await save.boundingBox())?.width).toBe(width)
  await saved.getByLabel('Lýsing').fill('Hlaðinn grjótveggur')
  await expect(save).toHaveAccessibleName('Vista lýsingu')
})

test('a description saved over the limit is shown whole and must be shortened to save', async ({
  page,
}) => {
  await page.goto('/vefstjorn/media')
  const filename = `${unique('hledsla')}.webp`
  const id = await uploadPhoto(page, filename)
  // The API refuses one this long, so it is put in the list as an older limit would have left it.
  const long = 'a'.repeat(200)
  await page.route('**/api/cms/admin/media', async (route) => {
    const response = await route.fetch()
    const items = (await response.json()) as { id: string; alt: string | null }[]
    const json = items.map((i) => (i.id === id ? { ...i, alt: long } : i))
    await route.fulfill({ response, json })
  })
  const patches: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PATCH') patches.push(r.url())
  })
  await page.reload()

  const photo = card(page, filename)
  const field = photo.getByLabel('Lýsing')
  const save = photo.getByRole('button', { name: 'Vista lýsingu', exact: true })
  await expect(field).toHaveValue(long)
  await expect(photo.getByText('200/125', { exact: true })).toBeVisible()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toHaveAccessibleDescription(/Hámarkið er 125 stafir/)
  await expect(save).toBeDisabled()

  // Editing takes off only what was deleted, and Enter doesn't send it either.
  // The End key doesn't reach the end of a wrapped textarea on every platform.
  await field.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(el.value.length, el.value.length)
  })
  await field.press('Backspace')
  await expect(field).toHaveValue(long.slice(1))
  await field.press('Enter')
  await expect(save).toBeDisabled()
  expect(patches).toEqual([])

  await field.fill('Hlaðinn veggur')
  await expect(field).not.toHaveAttribute('aria-invalid')
  await save.click()
  await expect(photo.getByRole('status')).toHaveText('Vistað')
  expect(patches).toHaveLength(1)
})

test('library photos open full size, can be stepped through and closed three ways', async ({
  page,
}) => {
  await page.goto('/vefstjorn/media')
  const prefix = unique('lightbox').replace(' ', '-')
  const first = `${prefix}-a.webp`
  const second = `${prefix}-b.webp`
  await uploadPhoto(page, first)
  await uploadPhoto(page, second)
  await page.reload()
  await page.getByLabel('Leita', { exact: true }).fill(prefix)
  await expect(page.getByRole('listitem', { name: /lightbox/ })).toHaveCount(2)

  const viewer = page.getByRole('dialog', { name: 'Mynd í fullri stærð', exact: true })
  await expect(viewer).toHaveCount(0)
  await card(page, first)
    .getByRole('button', { name: 'Skoða mynd í fullri stærð', exact: true })
    .click()
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('af 2')
  const shown = viewer.locator('img')
  await expect(shown).toHaveAttribute('src', /^\/img\/1920\//)
  const before = await shown.getAttribute('src')
  const previous = viewer.getByRole('button', { name: 'Fyrri mynd', exact: true })
  await expect(previous).toBeDisabled()

  // Step with the button, then back with the arrow key.
  await viewer.getByRole('button', { name: 'Næsta mynd', exact: true }).click()
  await expect(shown).not.toHaveAttribute('src', before ?? '')
  await expect(viewer.getByRole('button', { name: 'Næsta mynd', exact: true })).toBeDisabled()
  await page.keyboard.press('ArrowLeft')
  await expect(shown).toHaveAttribute('src', before ?? '')

  // Escape, the close button and a tap outside the photo each close it.
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await card(page, second)
    .getByRole('button', { name: 'Skoða mynd í fullri stærð', exact: true })
    .click()
  await viewer.getByRole('button', { name: 'Loka mynd', exact: true }).click()
  await expect(viewer).toHaveCount(0)
  await card(page, second)
    .getByRole('button', { name: 'Skoða mynd í fullri stærð', exact: true })
    .click()
  await viewer.click({ position: { x: 5, y: 200 } })
  await expect(viewer).toHaveCount(0)

  // The card's own actions still work.
  await expect(card(page, second).getByRole('button', { name: 'Eyða', exact: true })).toBeVisible()
})

test('editors open their photos full size and keep replace, remove and reorder', async ({
  page,
}) => {
  await page.goto('/vefstjorn/media')
  const one = await uploadPhoto(page, `${unique('einn')}.webp`)
  const two = await uploadPhoto(page, `${unique('tveir')}.webp`)
  const name = unique('Kranabíll')
  const slug = await createItem(page, 'equipment', { name, photo: { mediaId: one } })
  const title = unique('Garður')
  const project = await createItem(page, 'projects', {
    title,
    photos: [
      { kind: 'image', mediaId: one },
      { kind: 'image', mediaId: two },
    ],
  })

  // One photo field.
  await page.goto(`/vefstjorn/equipment/${slug}`)
  await page.getByRole('button', { name: 'Skoða mynd í fullri stærð', exact: true }).click()
  const viewer = page.getByRole('dialog', { name: 'Mynd í fullri stærð', exact: true })
  await expect(viewer.locator('img')).toHaveAttribute('src', `/img/1920/${one}`)
  // A single photo has nothing to step through.
  await expect(viewer.getByRole('button', { name: 'Næsta mynd', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Skipta um mynd', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fjarlægja mynd', exact: true })).toBeVisible()

  // A gallery steps through its photos, and reordering still works.
  await page.goto(`/vefstjorn/projects/${project}`)
  const gallery = page.getByRole('group', { name: 'Myndir og myndbönd', exact: true })
  await gallery.getByRole('button', { name: 'Skoða mynd 2 í fullri stærð', exact: true }).click()
  await expect(viewer.locator('img')).toHaveAttribute('src', `/img/1920/${two}`)
  await page.keyboard.press('ArrowLeft')
  await expect(viewer.locator('img')).toHaveAttribute('src', `/img/1920/${one}`)
  await viewer.getByRole('button', { name: 'Loka mynd', exact: true }).click()
  await expect(viewer).toHaveCount(0)
  await gallery.getByRole('button', { name: 'Færa atriði 2 upp', exact: true }).click()
  await gallery.getByRole('button', { name: 'Skoða mynd 1 í fullri stærð', exact: true }).click()
  await expect(viewer.locator('img')).toHaveAttribute('src', `/img/1920/${two}`)
})
