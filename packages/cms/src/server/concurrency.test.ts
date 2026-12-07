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
 * write in a later D1 batch, so the `updatedAt` an editor loaded, and what happens between the
 * read and the batch, are what these tests are about.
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
  singletons: { settings: { fields: { phone: text() } } },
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
  return res.json<{ slug: string; updatedAt: number }>()
}

/** A save as Vefstjórn sends it; `updatedAt` is the version of the row the editor loaded. */
const put = (type: string, slug: string, body: Record<string, unknown>) =>
  call('PUT', `/admin/content/${type}/${slug}?translate=0`, body)

interface Stored {
  updatedAt: number
  data: Record<string, unknown>
}
const stored = async (type: string, slug: string, locale = 'is') =>
  (await call('GET', `/admin/content/${type}/${slug}?locale=${locale}`)).json<Stored>()

/**
 * A database whose batches are preceded by `rival`, up to `times` of them: another editor
 * saving between this one's read and its write.
 */
function racing(rival: () => Promise<unknown>, times = Infinity): Db {
  const real = drizzle(db.d1)
  let left = times
  return new Proxy(real, {
    get(target, key) {
      if (key !== 'batch') return Reflect.get(target, key) as unknown
      return async (...args: Parameters<Db['batch']>) => {
        if (left-- > 0) await rival()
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

describe('saving with the updatedAt the editor loaded', () => {
  it('two saves from the same base: the second gets 409 and the first is kept', async () => {
    const { slug, updatedAt } = await create('equipment', { name: 'Kranabíll' })
    const first = await put('equipment', slug, { updatedAt, data: { name: 'Kranabíll A' } })
    expect(first.status).toBe(200)

    const second = await put('equipment', slug, { updatedAt, data: { name: 'Kranabíll B' } })
    expect(second.status).toBe(409)
    expect(await second.json()).toEqual({ error: 'conflict' })
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll A')
  })

  it('answers with the new updatedAt, which the next save can send', async () => {
    const { slug, updatedAt } = await create('equipment', { name: 'Kranabíll' })
    const first = await (
      await put('equipment', slug, { updatedAt, data: { name: 'Kranabíll A' } })
    ).json<{ updatedAt: number }>()
    expect(first.updatedAt).toBeGreaterThan(updatedAt)
    expect((await stored('equipment', slug)).updatedAt).toBe(first.updatedAt)

    const next = await put('equipment', slug, {
      updatedAt: first.updatedAt,
      data: { name: 'Kranabíll B' },
    })
    expect(next.status).toBe(200)
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll B')
  })

  it('a refused save writes nothing, in any locale', async () => {
    const { slug, updatedAt } = await create('equipment', { name: 'Kranabíll' })
    await put('equipment', slug, { updatedAt, data: { name: 'Kranabíll A' } })
    const before = await stored('equipment', slug, 'en')

    const refused = await put('equipment', slug, { updatedAt, data: { name: 'Annað' } })
    expect(refused.status).toBe(409)
    expect(await stored('equipment', slug, 'en')).toEqual(before)
  })

  it('a save that leaves out updatedAt still works, checked only against its own read', async () => {
    const { slug } = await create('equipment', { name: 'Kranabíll' })
    expect((await put('equipment', slug, { data: { name: 'Kranabíll A' } })).status).toBe(200)
    expect((await put('equipment', slug, { data: { name: 'Kranabíll B' } })).status).toBe(200)
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll B')
  })

  it('a singleton saved for the first time: the second first save gets 409', async () => {
    const first = await put('settings', 'settings', { updatedAt: null, data: { phone: '1' } })
    expect(first.status).toBe(200)
    const second = await put('settings', 'settings', { updatedAt: null, data: { phone: '2' } })
    expect(second.status).toBe(409)
    expect((await stored('settings', 'settings')).data.phone).toBe('1')
  })

  it('an English edit made after an Icelandic editor loaded the page survives its save', async () => {
    const { slug, updatedAt } = await create('equipment', { name: 'Kranabíll' })
    await put('equipment', slug, {
      locale: 'en',
      updatedAt: (await stored('equipment', slug, 'en')).updatedAt,
      data: { name: 'Crane truck' },
    })
    // The Icelandic editor loaded before the English edit and saves a change to another text.
    const res = await put('equipment', slug, { updatedAt, data: { name: 'Kranabíll' } })
    expect(res.status).toBe(200)
    expect((await stored('equipment', slug, 'en')).data.name).toBe('Crane truck')
  })

  const englishEdit = (slug: string) => () =>
    updateDocument(drizzle(db.d1), cms, 'equipment', slug, {
      locale: 'en',
      data: { name: 'Crane truck' },
    })

  it('an English edit made while an Icelandic save is in flight survives it: the save reads again', async () => {
    const { slug } = await create('equipment', { name: 'Kranabíll' })
    const result = await updateDocument(racing(englishEdit(slug), 1), cms, 'equipment', slug, {
      data: { name: 'Kranabíll' },
    })
    expect(result).toMatchObject({ slug })
    expect((await stored('equipment', slug, 'en')).data.name).toBe('Crane truck')
  })

  it('English edits that keep landing during an Icelandic save get it a 409, and nothing is written', async () => {
    const { slug } = await create('equipment', { name: 'Kranabíll' })
    const result = await updateDocument(racing(englishEdit(slug)), cms, 'equipment', slug, {
      data: { name: 'Kranabíll 2' },
    })
    expect(result).toEqual({ error: 409, issues: 'conflict' })
    expect((await stored('equipment', slug, 'en')).data.name).toBe('Crane truck')
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll')
  })

  it('an English save whose Icelandic source changed meanwhile is made again from the new source', async () => {
    const { slug } = await create('equipment', { name: 'Kranabíll' })
    const rival = () =>
      updateDocument(drizzle(db.d1), cms, 'equipment', slug, { data: { name: 'Kranabíll 2' } })
    const result = await updateDocument(racing(rival, 1), cms, 'equipment', slug, {
      locale: 'en',
      data: { name: 'Crane' },
    })
    expect(result).toMatchObject({ slug })
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll 2')
  })

  it('the editor’s own row going stale in flight is a 409 even after the second read', async () => {
    const { slug, updatedAt } = await create('equipment', { name: 'Kranabíll' })
    const rival = () =>
      updateDocument(drizzle(db.d1), cms, 'equipment', slug, { data: { name: 'Kranabíll 2' } })
    const result = await updateDocument(racing(rival, 1), cms, 'equipment', slug, {
      updatedAt,
      data: { name: 'Kranabíll 3' },
    })
    expect(result).toEqual({ error: 409, issues: 'conflict' })
    expect((await stored('equipment', slug)).data.name).toBe('Kranabíll 2')
  })
})

describe('deleting a photo', () => {
  it('writes nothing when a document using it changed after it was read', async () => {
    const a = await uploaded('a.webp')
    const { slug } = await create('projects', {
      title: 'Garður',
      photos: [{ kind: 'image', mediaId: a.id }],
    })
    const rival = () =>
      updateDocument(drizzle(db.d1), cms, 'projects', slug, {
        data: { title: 'Nýr titill', photos: [{ kind: 'image', mediaId: a.id }] },
      })
    const result = await deleteMedia(racing(rival), db.r2, cms, a.id, { removeFromGalleries: true })
    expect(result).toEqual({ error: 'conflict' })

    // The other editor's save stands, the photo is still in the gallery and still exists.
    const doc = await stored('projects', slug)
    expect(doc.data).toMatchObject({ title: 'Nýr titill', photos: [{ mediaId: a.id }] })
    expect((await db.r2.list()).objects).not.toHaveLength(0)
    expect((await call('GET', '/admin/media')).status).toBe(200)
    expect(await (await call('GET', '/admin/media')).json()).toHaveLength(1)
  })

  it('still removes the photo from galleries when nothing changed in between', async () => {
    const a = await uploaded('a.webp')
    const { slug } = await create('projects', {
      title: 'Garður',
      photos: [{ kind: 'image', mediaId: a.id }],
    })
    const res = await call('DELETE', `/admin/media/${a.id}?galleries=remove`)
    expect(res.status).toBe(200)
    expect((await stored('projects', slug)).data.photos).toEqual([])
  })
})
