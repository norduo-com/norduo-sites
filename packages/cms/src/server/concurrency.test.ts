import { drizzle } from 'drizzle-orm/d1'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { defineCms } from '../define'
import { gallery, text } from '../fields'
import type { MediaInfo } from '../media'
import { testDatabase } from '../test/d1'
import { updateDocument } from './documents'
import { createCmsApi } from './index'
import { deleteMedia } from './library'
import type { Db } from './types'

/**
 * Two editors, or two tabs, saving the same document. Saves and photo deletes read first and
 * write in a later D1 batch, so what happens in between is what these tests are about.
 */

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is', 'en'],
    defaultLocale: 'is',
  },
  collections: {
    equipment: {
      titleField: 'name',
      fields: { name: text({ required: true, i18n: true }) },
    },
    projects: {
      titleField: 'title',
      fields: { title: text({ required: true, i18n: true }), photos: gallery() },
    },
  },
})

let db: Awaited<ReturnType<typeof testDatabase>>
const api = createCmsApi(cms)

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
})

const env = () => ({ DB: db.d1, MEDIA: db.r2, IMAGES: db.images, ENVIRONMENT: 'development' })

function call(method: string, path: string, body?: unknown) {
  return api.request(
    path,
    {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    },
    env(),
  )
}

async function create(type: string, data: Record<string, unknown>) {
  const res = await call('POST', `/admin/content/${type}`, { status: 'published', data })
  expect(res.status).toBe(201)
  return (await res.json<{ slug: string }>()).slug
}

async function nameOf(slug: string, locale = 'is') {
  const res = await call('GET', `/admin/content/equipment/${slug}?locale=${locale}`)
  return (await res.json<{ data: { name: string } }>()).data.name
}

/** A database whose next batch is preceded by `rival`: another editor saving in between. */
function racing(rival: () => Promise<unknown>): Db {
  const real = drizzle(db.d1)
  return new Proxy(real, {
    get(target, key) {
      if (key !== 'batch') return Reflect.get(target, key) as unknown
      return async (...args: Parameters<Db['batch']>) => {
        await rival()
        return target.batch(...args)
      }
    },
  })
}

async function uploaded(name: string): Promise<MediaInfo> {
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#4a7' } })
    .webp()
    .toBuffer()
  const form = new FormData()
  form.append('file', new File([new Uint8Array(bytes)], name, { type: 'image/webp' }))
  const res = await api.request('/admin/media', { method: 'POST', body: form }, env())
  expect(res.status).toBe(201)
  return res.json<MediaInfo>()
}

describe('last write wins (before optimistic concurrency)', () => {
  it('two saves from the same base: the second silently replaces the first', async () => {
    const slug = await create('equipment', { name: 'Kranabíll' })
    const put = (name: string) =>
      call('PUT', `/admin/content/equipment/${slug}?translate=0`, { data: { name } })
    expect((await put('Kranabíll A')).status).toBe(200)
    expect((await put('Kranabíll B')).status).toBe(200)
    expect(await nameOf(slug)).toBe('Kranabíll B')
  })

  it('an Icelandic save rebuilds English from a read that missed a concurrent English edit', async () => {
    const slug = await create('equipment', { name: 'Kranabíll' })
    await call('PUT', `/admin/content/equipment/${slug}?translate=0`, {
      locale: 'en',
      data: { name: 'Crane' },
    })
    const rival = () =>
      updateDocument(drizzle(db.d1), cms, 'equipment', slug, {
        locale: 'en',
        data: { name: 'Crane truck' },
      })
    await updateDocument(racing(rival), cms, 'equipment', slug, {
      data: { name: 'Kranabíll' },
    })
    // The English edit made while the Icelandic save was in flight is gone.
    expect(await nameOf(slug, 'en')).toBe('Crane')
  })

  it('deleting a photo overwrites a gallery edit made after it read the document', async () => {
    const a = await uploaded('a.webp')
    const slug = await create('projects', {
      title: 'Garður',
      photos: [{ kind: 'image', mediaId: a.id }],
    })
    const rival = () =>
      updateDocument(drizzle(db.d1), cms, 'projects', slug, {
        data: { title: 'Nýr titill', photos: [{ kind: 'image', mediaId: a.id }] },
      })
    const result = await deleteMedia(racing(rival), db.r2, cms, a.id, { removeFromGalleries: true })
    expect(result).toEqual({ ok: true })
    const doc = await (
      await call('GET', `/admin/content/projects/${slug}`)
    ).json<{
      data: { title: string }
    }>()
    expect(doc.data.title).toBe('Garður')
  })
})
