import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { defineCms } from '../define'
import { gallery, image, relation, text } from '../fields'
import {
  type AdminDocument,
  type AdminMedia,
  createCmsApi,
  hasMetadata,
  listPublished,
  type Translator,
} from '../server/index'
import { testDatabase } from '../test/d1'
import { runSeed } from './run'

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
        summary: text({ i18n: true }),
        services: relation('services', { many: true }),
        photos: gallery(),
      },
    },
    services: {
      fields: { name: text({ required: true, i18n: true }), image: image() },
    },
  },
  singletons: { settings: { fields: { company: text({ required: true }) } } },
})

let db: Awaited<ReturnType<typeof testDatabase>>
let dir: string
beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
  dir = await mkdtemp(join(tmpdir(), 'seed-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** The CMS API in process: `fetch` for the runner, and `call` to read what it wrote. */
function server() {
  const calls: string[][] = []
  const translate: Translator = ({ segments }) => {
    calls.push(segments)
    return Promise.resolve(segments.map((s) => `EN ${s}`))
  }
  const app = createCmsApi(cms, { translator: translate })
  const pending: Promise<unknown>[] = []
  const ctx = {
    waitUntil: (p: Promise<unknown>) => pending.push(p),
    passThroughOnException: () => undefined,
    props: {},
  }
  const env = { DB: db.d1, MEDIA: db.r2, IMAGES: db.images, ENVIRONMENT: 'development' }
  const seen: Headers[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(new Headers(init?.headers))
    const url = new URL(input instanceof Request ? input.url : input)
    return app.request(`${url.pathname}${url.search}`, init, env, ctx)
  }) as typeof fetch
  const call = async <T>(path: string) => {
    await Promise.all(pending.splice(0))
    return (await app.request(`/admin${path}`, {}, env, ctx)).json<T>()
  }
  return { fetch: fetcher, call, calls, seen, settle: () => Promise.all(pending.splice(0)) }
}

async function put(path: string, content: unknown) {
  await mkdir(dirname(join(dir, path)), { recursive: true })
  await writeFile(
    join(dir, path),
    content instanceof Uint8Array ? content : JSON.stringify(content, null, 2),
  )
}

/** A phone-sized JPEG with camera and GPS tags. */
const phonePhoto = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#4a7' } })
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '64/1 8/1 0/1' } })
    .jpeg()
    .toBuffer()

async function folder() {
  await put('media/hellur.jpg', await phonePhoto())
  await put('media/gardur.mp4', new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]))
  await put('services.json', [
    { key: 'paving', data: { name: 'Hellulögn', image: { src: 'media/hellur.jpg' } } },
    { key: 'walls', data: { name: 'Hleðsla' } },
  ])
  await put('projects.json', [
    {
      status: 'published',
      data: {
        title: 'Garður í Garðabæ',
        summary: 'Hellur og hleðsla',
        services: ['walls', 'paving'],
        photos: [
          { kind: 'image', src: 'media/hellur.jpg', alt: 'Hellur við hús', cover: true },
          { kind: 'video', src: 'media/gardur.mp4' },
        ],
      },
      locales: { en: { title: 'A garden in Garðabær' } },
    },
    { status: 'draft', data: { title: '[Heiti verkefnis]' } },
  ])
  await put('settings.json', { data: { company: 'Berghald' } })
}

const seedOptions = (s: ReturnType<typeof server>, target: 'local' | 'prod') => ({
  config: cms,
  source: dir,
  api: 'http://seed.test',
  target,
  fetch: s.fetch,
  log: () => undefined,
})

describe('runSeed', () => {
  it('loads a folder through the admin API: photos, relations, drafts and English', async () => {
    await folder()
    const s = server()
    await runSeed(seedOptions(s, 'local'))

    const services = await s.call<AdminDocument[]>('/content/services')
    expect(services.map((d) => d.data.name)).toEqual(['Hellulögn', 'Hleðsla'])
    const projects = await s.call<AdminDocument[]>('/content/projects')
    expect(projects.map((p) => [p.data.title, p.status])).toEqual([
      ['Garður í Garðabæ', 'published'],
      ['[Heiti verkefnis]', 'draft'],
    ])
    const [project] = projects
    expect(project?.data.services).toEqual([services[1]?.slug, services[0]?.slug])

    // The photo went up once as a clean master ≤ 2560 px, with its alt text.
    const media = await s.call<AdminMedia[]>('/media')
    const photo = media.find((m) => m.filename === 'hellur.jpg')
    const video = media.find((m) => m.filename === 'gardur.mp4')
    expect(media).toHaveLength(2)
    expect(photo).toMatchObject({ width: 2560, height: 1707, alt: 'Hellur við hús' })
    expect(services[0]?.data.image).toEqual({ mediaId: photo?.id })
    expect(project?.data.photos).toEqual([
      { kind: 'image', mediaId: photo?.id, alt: 'Hellur við hús', cover: true },
      { kind: 'video', mediaId: video?.id },
    ])
    const stored = await db.r2.get(`media/${String(photo?.id)}.webp`)
    expect(hasMetadata(new Uint8Array(await (stored?.arrayBuffer() ?? new ArrayBuffer(0))))).toBe(
      false,
    )

    // English from the seed counts as written by hand; the rest is machine translated.
    const english = await s.call<AdminDocument>(
      `/content/projects/${String(project?.slug)}?locale=en`,
    )
    expect(english.data).toMatchObject({
      title: 'A garden in Garðabær',
      summary: 'EN Hellur og hleðsla',
    })
    expect(english.translations?.title?.state).toBe('reviewed')
    expect(english.translations?.summary?.state).toBe('machine')
    expect(s.calls.flat()).not.toContain('Garður í Garðabæ')

    expect((await s.call<AdminDocument>('/content/settings/settings')).data).toEqual({
      company: 'Berghald',
    })
    const live = await listPublished(db.d1, cms, 'projects', { fields: ['title'] })
    expect(live.map((p) => p.data.title)).toEqual(['Garður í Garðabæ'])
  })

  it('wipes local content first, so it can run again and again', async () => {
    await folder()
    const s = server()
    await runSeed(seedOptions(s, 'local'))
    await runSeed(seedOptions(s, 'local'))
    await s.settle()
    expect(await s.call<AdminDocument[]>('/content/projects')).toHaveLength(2)
    expect(await s.call<AdminMedia[]>('/media')).toHaveLength(2)
  })

  it('leaves every text pending with translate: false', async () => {
    await folder()
    const s = server()
    await runSeed({ ...seedOptions(s, 'local'), translate: false })
    const [project] = await s.call<AdminDocument[]>('/content/projects')
    const english = await s.call<AdminDocument>(
      `/content/projects/${String(project?.slug)}?locale=en`,
    )
    expect(english.translations?.title?.state).toBe('reviewed')
    expect(english.translations?.summary?.state).toBe('pending')
    expect(s.calls).toEqual([])
  })

  it('seeds production once: it refuses when any document exists, and wipes nothing', async () => {
    await folder()
    const s = server()
    await runSeed({ ...seedOptions(s, 'prod'), headers: { 'cf-access-client-id': 'id' } })
    expect(s.seen.every((h) => h.get('cf-access-client-id') === 'id')).toBe(true)
    await s.settle()

    await expect(runSeed(seedOptions(s, 'prod'))).rejects.toThrow(/already has content/)
    expect(await s.call<AdminDocument[]>('/content/projects')).toHaveLength(2)
    expect(await s.call<AdminMedia[]>('/media')).toHaveLength(2)
  })

  it('writes nothing when the folder has a problem', async () => {
    await folder()
    await put('settings.json', { data: {} })
    const s = server()
    await expect(runSeed(seedOptions(s, 'local'))).rejects.toThrow(/settings\.json/)
    expect(s.seen).toEqual([])
  })
})
