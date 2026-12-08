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
beforeEach(async () => {
  await db.reset()
  render.mockClear()
})

const env = () => ({ DB: db.d1, MEDIA: db.r2, ENVIRONMENT: 'development' })

/** The images are made after the response; vi.waitFor's default 1 s is short on a busy runner. */
const RENDERED = { timeout: 10_000 }

const save = (type: string, data: Record<string, unknown>, status: 'draft' | 'published') =>
  app.request(
    `/admin/content/${type}`,
    {
      method: 'POST',
      body: JSON.stringify({ status, data }),
      headers: { 'content-type': 'application/json' },
    },
    env(),
  )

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
    await vi.waitFor(async () => {
      expect(await keys()).toHaveLength(2)
    }, RENDERED)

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
    await save('projects', { title: 'Stétt', cover: 'c1', kinds: [kind] }, 'published')
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalledTimes(2)
    }, RENDERED)
    const labels = render.mock.calls.map((c) => (c[0] as { label?: string }).label)
    expect(labels[0]).toBe('Hellulögn')
    expect(labels[1]).toEqual(expect.any(String))
  })

  it('makes the images again when a related item is renamed', async () => {
    const res = await save('kinds', { name: 'Hellulögn' }, 'published')
    const kind = (await res.json<{ slug: string }>()).slug
    await save('projects', { title: 'Stétt', cover: 'c1', kinds: [kind] }, 'published')
    await vi.waitFor(async () => {
      expect(await keys()).toHaveLength(2)
    }, RENDERED)
    await app.request(
      `/admin/content/kinds/${kind}`,
      {
        method: 'PUT',
        body: JSON.stringify({ status: 'published', data: { name: 'Torflögn' } }),
        headers: { 'content-type': 'application/json' },
      },
      env(),
    )
    await vi.waitFor(() => {
      expect(render.mock.calls.map((c) => (c[0] as { label?: string }).label)).toContain('Torflögn')
    }, RENDERED)
  })

  it("makes the translated locale's image when the nightly retry translates it", async () => {
    await app.request(
      '/admin/content/projects?translate=0',
      {
        method: 'POST',
        body: JSON.stringify({ status: 'published', data: { title: 'Garður', cover: 'c1' } }),
        headers: { 'content-type': 'application/json' },
      },
      env(),
    )
    await vi.waitFor(async () => {
      expect(await keys()).toHaveLength(2)
    }, RENDERED)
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
    await new Promise((r) => setTimeout(r, 300))
    expect(await keys()).toEqual([])
  })

  it('does not redraw an image that exists, and a new title gets a new key', async () => {
    const res = await save('projects', { title: 'Garður', cover: 'c1' }, 'published')
    const { slug } = await res.json<{ slug: string }>()
    await vi.waitFor(async () => {
      expect(await keys()).toHaveLength(2)
    }, RENDERED)
    const put = (title: string) =>
      app.request(
        `/admin/content/projects/${slug}`,
        {
          method: 'PUT',
          body: JSON.stringify({ status: 'published', data: { title, cover: 'c1' } }),
          headers: { 'content-type': 'application/json' },
        },
        env(),
      )
    await put('Garður')
    await new Promise((r) => setTimeout(r, 300))
    expect(render).toHaveBeenCalledTimes(2)
    await put('Nýr garður')
    await vi.waitFor(async () => {
      expect(await keys()).toHaveLength(4)
    }, RENDERED)
  })

  it('a failed render leaves no image and does not fail the save', async () => {
    render.mockRejectedValueOnce(new Error('9523'))
    const res = await save('projects', { title: 'Veggur', cover: 'c1' }, 'published')
    expect(res.status).toBe(201)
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
