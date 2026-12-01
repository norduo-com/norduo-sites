import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { defineCms } from '../define'
import { image, text } from '../fields'
import { testDatabase } from '../test/d1'
import { type AdminDocument, type AdminMedia, contentVersion, createCmsApi } from './index'

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is', 'en'],
    defaultLocale: 'is',
  },
  collections: {
    equipment: { fields: { name: text({ required: true }), photo: image() } },
  },
  singletons: { settings: { fields: { company: text() } } },
})

let db: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
})

const app = createCmsApi(cms)

function client(ENVIRONMENT: string) {
  const env = { DB: db.d1, MEDIA: db.r2, IMAGES: db.images, ENVIRONMENT }
  return (method: string, path: string, body?: unknown) =>
    app.request(
      `/admin${path}`,
      {
        method,
        ...(body instanceof FormData
          ? { body }
          : body === undefined
            ? {}
            : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      },
      env,
    )
}

/** An item with a photo and a saved singleton. */
async function fill() {
  const call = client('development')
  const form = new FormData()
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#4a7' } })
    .webp()
    .toBuffer()
  form.set('file', new File([new Uint8Array(bytes)], 'mynd.webp', { type: 'image/webp' }))
  const { id } = await (await call('POST', '/media', form)).json<{ id: string }>()
  await call('POST', '/content/equipment', { data: { name: 'Kranabíll', photo: { mediaId: id } } })
  await call('PUT', '/content/settings/settings', { data: { company: 'Berghald' } })
}

describe('POST /admin/reset', () => {
  it('empties every document, photo and stored file in development', async () => {
    await fill()
    const call = client('development')
    const before = await contentVersion(db.d1)
    expect((await call('POST', '/reset')).status).toBe(200)
    expect(await (await call('GET', '/content/equipment')).json<AdminDocument[]>()).toEqual([])
    expect((await call('GET', '/content/settings/settings')).status).toBe(404)
    expect(await (await call('GET', '/media')).json<AdminMedia[]>()).toEqual([])
    expect((await db.r2.list()).objects).toEqual([])
    expect(await contentVersion(db.d1)).toBeGreaterThan(before)
  })

  it('refuses outside development and leaves the content alone', async () => {
    await fill()
    for (const env of ['production', 'preview', '']) {
      expect((await client(env)('POST', '/reset')).ok).toBe(false)
    }
    const docs = await (await client('development')('GET', '/content/equipment')).json<unknown[]>()
    expect(docs).toHaveLength(1)
  })
})
