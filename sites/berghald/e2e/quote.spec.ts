import { expect, type Page, test } from '@playwright/test'

// Content from seed/fixtures: the form sits on Verkefni (pages.spec.ts empties the home page).
// Locally there is no Turnstile key, so the check is skipped.

test('a visitor sends an enquiry with the service questions and lands on the thank-you page', async ({
  page,
}) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await expect(form.getByText('Reitir merktir * þarf að fylla út.', { exact: true })).toBeVisible()
  await form.getByLabel(/^Nafn/).fill('Prófun Jónsdóttir')
  await form.getByLabel(/^Sími/).fill('555 0100')
  await form.getByLabel(/^Netfang/).fill('profun@example.com')

  // Tegund verks is a row of chips, one per service; the service's own questions follow it.
  const chips = form.getByRole('group', { name: 'Tegund verks', exact: true })
  await expect(chips.getByRole('radio')).toHaveCount(4)
  await chips.getByText('Hellulögn', { exact: true }).click()
  await expect(chips.getByRole('radio', { name: 'Hellulögn', exact: true })).toBeChecked()
  await form.getByLabel('Staðsetning', { exact: true }).fill('Garðabær')
  await form.getByLabel('Áætluð stærð (m²)', { exact: true }).fill('40')
  await form.getByLabel(/^Lýsing á verki/).fill('Prufufyrirspurn úr e2e')

  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  await expect(page).toHaveURL(/\/takk-fyrir$/)
  // A client-side navigation loads the page's data from /takk-fyrir.data: it must not end in
  // the error page.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Takk fyrir fyrirspurnina')
})

test('the form is checked in the browser before anything is sent', async ({ page }) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel(/^Netfang/).fill('ekki-netfang')
  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  // Nafn, Sími, Netfang and Lýsing á verki are required.
  await expect(form.getByText('Vinsamlegast fylltu út þennan reit.', { exact: true })).toHaveCount(
    4,
  )
  await expect(page).toHaveURL('/verkefni')
})

test('the contact details come from Stillingar and the privacy note links to the privacy page', async ({
  page,
}) => {
  await page.goto('/verkefni')
  const block = page.locator('[data-block="quoteForm"]')
  // The phone number and email are the ones saved in Stillingar, not text of the block.
  await expect(block.locator('a.big')).toHaveAttribute('href', /^tel:\+354\d+$/)
  await expect(block.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:.+@/)
  await expect(
    block.getByRole('link', { name: 'persónuverndarstefnunni', exact: true }),
  ).toHaveAttribute('href', '/personuvernd')
})

for (const path of ['/verkefni', '/en/projects']) {
  test(`the photo upload button on ${path} has room around its icon and label`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto(path)
    const room = await page.locator('.drop label.btn').evaluate((label) => {
      const box = label.getBoundingClientRect()
      const content = document.createRange()
      content.selectNodeContents(label)
      const inner = content.getBoundingClientRect()
      const zone = label.parentElement?.getBoundingClientRect()
      return {
        left: inner.left - box.left,
        right: box.right - inner.right,
        outside: box.right - (zone?.right ?? 0),
      }
    })
    expect(room.left).toBeGreaterThanOrEqual(16)
    expect(room.right).toBeGreaterThanOrEqual(16)
    expect(room.outside).toBeLessThanOrEqual(0)
  })
}

test('?job= picks the service, and the English form sends to the English thank-you page', async ({
  page,
}) => {
  await page.goto('/en/services')
  // The link on a service's card, not the one in the header.
  const href = await page
    .getByRole('article')
    .first()
    .getByRole('link', { name: 'Get a quote', exact: true })
    .getAttribute('href')
  // The link goes to the home page; the same ?job= works on any page with the form.
  const job = new URL(href ?? '/', 'http://localhost').searchParams.get('job') ?? ''
  expect(job).not.toBe('')
  await page.goto(`/en/projects?job=${job}`)
  const form = page.locator('[data-block="quoteForm"] form')
  await expect(form.locator(`input[type="radio"][value="${job}"]`)).toBeChecked()

  await form.getByLabel(/^Name/).fill('Test Person')
  await form.getByLabel(/^Phone/).fill('555 0100')
  await form.getByLabel(/^Email/).fill('test@example.com')
  await form.getByLabel(/^Description of the job/).fill('An English enquiry')
  await form.getByRole('button', { name: 'Send enquiry', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/thank-you$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0)
})

// ---------- photos (#45) ----------

/** A 3000 × 2000 JPEG drawn in the browser, with an EXIF block (and a GPS tag name) added. */
async function photoWithExif(page: Page): Promise<Buffer> {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 3000
    canvas.height = 2000
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.fillStyle = '#2d6a4f'
    ctx.fillRect(0, 0, 3000, 2000)
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.8)
    })
    if (!blob) throw new Error('no blob')
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  const jpeg = Buffer.from(bytes)
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('GPSLatitude 64.1466 N')])
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), exif])
  segment.writeUInt16BE(exif.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)])
}

/** The pixel size from a JPEG's start-of-frame marker. */
function sizeOf(jpeg: Buffer) {
  let at = 2
  while (at + 9 < jpeg.length) {
    const marker = jpeg[at + 1] ?? 0
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: jpeg.readUInt16BE(at + 5), width: jpeg.readUInt16BE(at + 7) }
    }
    at += 2 + jpeg.readUInt16BE(at + 2)
  }
  throw new Error('No frame header')
}

test('three photos go up one by one at ≤ 2048 px with no EXIF, with a thumbnail each, then finish', async ({
  page,
}) => {
  const puts: { url: string; body: Buffer }[] = []
  const finished: string[] = []
  await page.route('**/api/cms/enquiries/**', async (route) => {
    const request = route.request()
    const body = request.postDataBuffer()
    if (request.method() === 'PUT' && body) puts.push({ url: request.url(), body })
    if (request.url().includes('/finish')) finished.push(request.url())
    await route.continue()
  })

  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel(/^Nafn/).fill('Prófun Jónsdóttir')
  await form.getByLabel(/^Sími/).fill('555 0100')
  await form.getByLabel(/^Netfang/).fill('profun@example.com')
  await form.getByLabel(/^Lýsing á verki/).fill('Prufufyrirspurn með myndum')
  const photo = await photoWithExif(page)
  expect(photo.includes('GPSLatitude')).toBe(true)
  await form.getByLabel(/^Myndir/).setInputFiles(
    [1, 2, 3].map((n) => ({
      name: `IMG_000${String(n)}.JPG`,
      mimeType: 'image/jpeg',
      buffer: photo,
    })),
  )
  await expect(form.getByTestId('photos').getByRole('listitem')).toHaveCount(3)

  await form.getByRole('button', { name: 'Senda fyrirspurn', exact: true }).click()
  await expect(page).toHaveURL(/\/takk-fyrir$/)

  expect(finished).toHaveLength(1)
  const full = puts.filter((p) => p.url.includes('/full?'))
  const thumb = puts.filter((p) => p.url.includes('/thumb?'))
  expect(full).toHaveLength(3)
  expect(thumb).toHaveLength(3)
  for (const { body } of puts)
    expect(body.includes('GPSLatitude') || body.includes('Exif')).toBe(false)
  for (const { body } of full) {
    expect(Math.max(...Object.values(sizeOf(body)))).toBeLessThanOrEqual(2048)
  }
  for (const { body } of thumb) {
    expect(Math.max(...Object.values(sizeOf(body)))).toBeLessThanOrEqual(400)
  }
})

test('a file that is not a photo is refused in the browser', async ({ page }) => {
  await page.goto('/verkefni')
  const form = page.locator('[data-block="quoteForm"] form')
  await form.getByLabel(/^Myndir/).setInputFiles({
    name: 'skjal.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  })
  await expect(form.getByRole('alert')).toContainText('skjal.pdf')
  await expect(form.getByTestId('photos')).toHaveCount(0)
})
