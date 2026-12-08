import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { relation, text } from '../fields'
import { type ShareImageSpec, shareKey } from '../share'
import { testDatabase } from '../test/d1'
import {
  createCmsApi,
  createShareRoute,
  fakeTranslator,
  retryTranslations,
  shareImagePath,
} from './index'

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is', 'en'],
    defaultLocale: 'is',
  },
  collections: {
    projects: {
      drafts: true,
      fields: {
        title: text({ required: true, i18n: true }),
        cover: text(),
        kinds: relation('kinds', { many: true }),
      },
    },
    kinds: { fields: { name: text({ required: true, i18n: true }) } },
    equipment: { fields: { name: text({ required: true, i18n: true }) } },
  },
})

const spec: ShareImageSpec = {
  collections: ['projects'],
  fields: ['title', 'cover', 'kinds'],
  labels: { field: 'kinds', collection: 'kinds', from: 'name' },
  version: 'v1',
  describe: (data, labels) =>
    typeof data.title === 'string' && typeof data.cover === 'string'
      ? {
          title: data.title,
          coverId: data.cover,
          ...(labels.length ? { label: labels.join(' · ') } : {}),
        }
      : null,
}

let db: Awaited<ReturnType<typeof testDatabase>>
const render = vi.fn((input: { title: string }) =>
  Promise.resolve(new TextEncoder().encode(input.title)),
)
const app = createCmsApi(cms, {
  translator: fakeTranslator,
  shareImage: { spec, render },
})

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
// The images are made after the response, in `waitUntil`. Collect those promises so a test
// awaits the work itself (`settled`) instead of polling or sleeping.
const pending: Promise<unknown>[] = []
const ctx = {
  waitUntil: (p: Promise<unknown>) => void pending.push(p),
  passThroughOnException: () => undefined,
  props: {},
} as unknown as ExecutionContext

/** Resolves once all the after-save work started so far has finished. */
const settled = async () => {
  while (pending.length > 0) await Promise.all(pending.splice(0))
}

beforeEach(async () => {
  await settled() // nothing from the previous test may touch the reset database
  await db.reset()
  render.mockClear()
})

const env = () => ({ DB: db.d1, MEDIA: db.r2, ENVIRONMENT: 'development' })

const request = (path: string, init: RequestInit) => app.request(path, init, env(), ctx)

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})

const save = (type: string, data: Record<string, unknown>, status: 'draft' | 'published') =>
  request(`/admin/content/${type}`, json('POST', { status, data }))

const keys = async () => (await db.r2.list({ prefix: 'share/' })).objects.map((o) => o.key)

describe('share images at publish', () => {
  it('makes one image per locale, under the key a loader computes', async () => {
    const res = await save(
      'projects',
      { title: 'Hellulögn í Þingholtum', cover: 'c1' },
      'published',
    )
    const { slug } = await res.json<{ slug: string }>()
    // The work runs after the response (and after the translation).
    await settled()
    expect(await keys()).toHaveLength(2)

    for (const locale of ['is', 'en']) {
      const rows = await db.d1
        .prepare('select data from documents where type = ? and slug = ? and locale = ?')
        .bind('projects', slug, locale)
        .all<{ data: string }>()
      const data = JSON.parse(rows.results[0]?.data ?? '{}') as Record<string, unknown>
      const path = await shareImagePath(env(), cms, spec, { type: 'projects', slug, locale }, data)
      expect(path).toMatch(new RegExp(`^/share/projects/${slug}\\.${locale}\\.[0-9a-f]{8}\\.jpg$`))
    }
    expect(render).toHaveBeenCalledTimes(2)
    expect(render.mock.calls[0]?.[0]).toMatchObject({ title: 'Hellulögn í Þingholtum' })
  })

  it('shows the names of the related items as the label, in each locale', async () => {
    const res = await save('kinds', { name: 'Hellulögn' }, 'published')
    const kind = (await res.json<{ slug: string }>()).slug
    await settled()
    render.mockClear()
    await save('projects', { title: 'Stétt', cover: 'c1', kinds: [kind] }, 'published')
    await settled()
    expect(render).toHaveBeenCalledTimes(2)
    const labels = render.mock.calls.map((c) => (c[0] as { label?: string }).label)
    expect(labels[0]).toBe('Hellulögn')
    expect(labels[1]).toEqual(expect.any(String))
  })

  it('makes the images again when a related item is renamed', async () => {
    const res = await save('kinds', { name: 'Hellulögn' }, 'published')
    const kind = (await res.json<{ slug: string }>()).slug
    await save('projects', { title: 'Stétt', cover: 'c1', kinds: [kind] }, 'published')
    await settled()
    expect(await keys()).toHaveLength(2)
    await request(
      `/admin/content/kinds/${kind}`,
      json('PUT', { status: 'published', data: { name: 'Torflögn' } }),
    )
    await settled()
    expect(render.mock.calls.map((c) => (c[0] as { label?: string }).label)).toContain('Torflögn')
  })

  it("makes the translated locale's image when the nightly retry translates it", async () => {
    await request(
      '/admin/content/projects?translate=0',
      json('POST', { status: 'published', data: { title: 'Garður', cover: 'c1' } }),
    )
    await settled()
    expect(await keys()).toHaveLength(2)
    await retryTranslations(cms, env(), {
      translator: fakeTranslator,
      shareImage: { spec, render },
    })
    expect(await keys()).toHaveLength(3)
  })

  it('makes none for a draft, an item with no cover, or another collection', async () => {
    await save('projects', { title: 'Drög', cover: 'c1' }, 'draft')
    await save('projects', { title: 'Án myndar' }, 'published')
    await save('equipment', { name: 'Kranabíll' }, 'published')
    await settled()
    expect(await keys()).toEqual([])
    expect(render).not.toHaveBeenCalled()
  })

  it('does not redraw an image that exists, and a new title gets a new key', async () => {
    const res = await save('projects', { title: 'Garður', cover: 'c1' }, 'published')
    const { slug } = await res.json<{ slug: string }>()
    await settled()
    expect(await keys()).toHaveLength(2)
    const put = (title: string) =>
      request(
        `/admin/content/projects/${slug}`,
        json('PUT', { status: 'published', data: { title, cover: 'c1' } }),
      )
    await put('Garður')
    await settled()
    expect(render).toHaveBeenCalledTimes(2)
    await put('Nýr garður')
    await settled()
    expect(await keys()).toHaveLength(4)
    expect(render).toHaveBeenCalledTimes(4)
  })

  it('a failed render leaves no image and does not fail the save', async () => {
    render.mockRejectedValueOnce(new Error('9523'))
    const res = await save('projects', { title: 'Veggur', cover: 'c1' }, 'published')
    expect(res.status).toBe(201)
    await settled()
    // The default locale's render failed; the other locale's still ran.
    expect(render).toHaveBeenCalledTimes(2)
    expect(await keys()).toHaveLength(1)
  })
})

describe('shareKey', () => {
  const item = { type: 'projects', slug: 'a', locale: 'is' }
  it('changes with the title, the cover and the layout version', () => {
    const base = shareKey(spec, item, { title: 'A', coverId: 'c' })
    expect(shareKey(spec, item, { title: 'B', coverId: 'c' })).not.toBe(base)
    expect(shareKey(spec, item, { title: 'A', coverId: 'd' })).not.toBe(base)
    expect(shareKey({ version: 'v2' }, item, { title: 'A', coverId: 'c' })).not.toBe(base)
    expect(shareKey(spec, item, { title: 'A', coverId: 'c' })).toBe(base)
  })
})

describe('/share route', () => {
  const route = createShareRoute()
  it('serves a stored image as immutable and 404s a miss', async () => {
    await db.r2.put('share/projects/a.is.0123abcd.jpg', new Uint8Array([1, 2, 3]))
    const hit = await route.request('/projects/a.is.0123abcd.jpg', {}, env())
    expect(hit.status).toBe(200)
    expect(hit.headers.get('cache-control')).toContain('immutable')
    const miss = await route.request('/projects/a.is.ffffffff.jpg', {}, env())
    expect(miss.status).toBe(404)
    expect(miss.headers.get('cache-control')).toBeNull()
  })

  it('refuses names outside the key scheme', async () => {
    const res = await route.request('/projects/..%2Fmedia.jpg', {}, env())
    expect(res.status).toBe(404)
  })
})
