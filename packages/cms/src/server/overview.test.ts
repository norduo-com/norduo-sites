import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { defineCms } from '../define'
import { text } from '../fields'
import { seo } from '../seo'
import { testDatabase } from '../test/d1'
import { createCmsApi } from './index'
import type { Overview } from './overview'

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
      drafts: true,
      titleField: 'name',
      fields: { name: text({ required: true, i18n: true }) },
    },
    team: { fields: { name: text({ required: true }) } },
  },
  singletons: { settings: { fields: { phone: text() } } },
  pages: {
    about: {
      route: '/um-okkur',
      localeRoutes: { en: '/about' },
      fields: { title: text({ i18n: true }) },
      seo: seo({ titleFrom: 'title' }),
    },
  },
})

let db: Awaited<ReturnType<typeof testDatabase>>
const app = createCmsApi(cms)

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
})

function call(method: string, path: string, body?: unknown) {
  return app.request(
    path,
    {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    },
    { DB: db.d1, ENVIRONMENT: 'development' },
  )
}

/** Saves happen in order; a tick between them gives each its own `updatedAt`. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

async function create(type: string, data: Record<string, unknown>, status = 'published') {
  await tick()
  const res = await call('POST', `/admin/content/${type}`, { status, data })
  expect(res.status).toBe(201)
  return (await res.json<{ slug: string }>()).slug
}

async function save(type: string, slug: string, body: Record<string, unknown>) {
  await tick()
  const res = await call('PUT', `/admin/content/${type}/${slug}`, body)
  expect(res.status).toBe(200)
}

async function overview() {
  const res = await call('GET', '/admin/overview')
  expect(res.status).toBe(200)
  return res.json<Overview>()
}

describe('Yfirlit', () => {
  it('lists the latest edits across collections, singletons and pages, newest first', async () => {
    const crane = await create('equipment', { name: 'Kranabíll' })
    await create('team', { name: 'Jón' })
    await save('settings', 'settings', { data: { phone: '555 1234' } })
    await save('pages', 'about', { data: { title: 'Um okkur' } })
    await save('equipment', crane, { status: 'draft', data: { name: 'Kranabíll 2' } })

    const { recent } = await overview()
    expect(recent.map((r) => [r.type, r.slug, r.title, r.status])).toEqual([
      ['equipment', crane, 'Kranabíll 2', 'draft'],
      ['pages', 'about', null, 'published'],
      ['settings', 'settings', null, 'published'],
      ['team', expect.any(String), null, 'published'],
    ])
  })

  // Machine translations rewrite the other locales after every save and nightly, so only the
  // default locale's saves say when an editor last changed a document.
  it('lists each document once, by its last save in the default locale', async () => {
    const crane = await create('equipment', { name: 'Kranabíll' })
    await create('equipment', { name: 'Smágrafa' })
    await save('equipment', crane, { locale: 'en', data: { name: 'Crane truck' } })

    const { recent } = await overview()
    expect(recent.map((r) => r.title)).toEqual(['Smágrafa', 'Kranabíll'])
  })

  it('shows at most eight edits', async () => {
    for (let i = 1; i <= 10; i++) await create('team', { name: `Starfsmaður ${String(i)}` })
    expect((await overview()).recent).toHaveLength(8)
  })

  it('counts Birt and Drög per collection, with every collection listed', async () => {
    await create('equipment', { name: 'Kranabíll' }, 'published')
    await create('equipment', { name: 'Smágrafa' }, 'draft')
    await create('equipment', { name: 'Vörubíll' }, 'draft')

    expect((await overview()).counts).toEqual({
      equipment: { published: 1, draft: 2 },
      team: { published: 0, draft: 0 },
    })
  })
})
