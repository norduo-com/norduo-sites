import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineCms } from '../define'
import { block, gallery, image, relation, repeater, richText, slug, text } from '../fields'
import { seo } from '../seo'
import { loadSeed, SeedError } from './folder'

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
        services: relation('services', { many: true }),
        photos: gallery(),
        slug: slug({ from: 'title' }),
      },
    },
    services: {
      fields: {
        name: text({ required: true, i18n: true }),
        image: image(),
        items: repeater({ item: text({ required: true, i18n: true }) }),
      },
    },
  },
  singletons: { settings: { fields: { company: text({ required: true }) } } },
  blocks: {
    text: block({ heading: text({ i18n: true }), body: richText({ i18n: true }) }),
    photo: block({ photo: image() }),
  },
  pages: {
    home: {
      route: '/',
      localeRoutes: { en: '/' },
      fields: { title: text({ i18n: true }) },
      seo: seo({ titleFrom: 'title' }),
      blocks: ['text', 'photo'],
    },
  },
})

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'seed-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function put(path: string, content: unknown) {
  await mkdir(dirname(join(dir, path)), { recursive: true })
  await writeFile(
    join(dir, path),
    typeof content === 'string' ? content : JSON.stringify(content, null, 2),
  )
}

/** The issues `loadSeed` refused the folder with. */
async function issuesOf() {
  const err: unknown = await loadSeed(cms, dir).then(
    () => null,
    (e: unknown) => e,
  )
  if (!(err instanceof SeedError)) throw new Error('expected a SeedError')
  return err.issues
}

describe('loadSeed', () => {
  it('reads a folder into documents in write order, with the photos they use', async () => {
    await put('media/hellur.jpg', 'jpeg bytes')
    await put('media/gardur.mp4', 'mp4 bytes')
    await put('media/plakat.jpg', 'jpeg bytes')
    await put('projects.json', [
      {
        status: 'published',
        data: {
          title: 'Hellulögn í Garðabæ',
          services: ['paving'],
          photos: [
            { kind: 'image', src: 'media/hellur.jpg', alt: 'Hellur', cover: true },
            { kind: 'video', src: 'media/gardur.mp4', poster: { src: 'media/plakat.jpg' } },
            { kind: 'embed', url: 'https://youtu.be/dQw4w9WgXcQ' },
          ],
        },
        locales: { en: { title: 'Paving in Garðabær' } },
      },
      { status: 'draft', data: { title: '[Heiti verkefnis]' } },
    ])
    await put('services.json', [
      {
        key: 'paving',
        data: {
          name: 'Hellulögn',
          image: { src: 'media/hellur.jpg' },
          items: [{ item: 'Hellur' }],
        },
      },
    ])
    await put('settings.json', { data: { company: 'Berghald' } })
    await put('pages/home.json', {
      data: {
        title: 'Forsíða',
        seo: { title: 'Berghald' },
        blocks: [
          { type: 'text', data: { heading: 'Um okkur' } },
          { type: 'photo', data: { photo: { src: 'media/hellur.jpg', alt: 'Hellur' } } },
        ],
      },
    })

    const seed = await loadSeed(cms, dir)

    expect(seed.documents.map((d) => [d.type, d.slug, d.status])).toEqual([
      ['services', null, 'published'],
      ['projects', null, 'published'],
      ['projects', null, 'draft'],
      ['settings', 'settings', 'published'],
      ['pages', 'home', 'published'],
    ])
    expect(seed.documents[1]?.locales).toEqual({ en: { title: 'Paving in Garðabær' } })
    expect(seed.media.map((m) => [m.src, m.kind, m.alt])).toEqual([
      ['media/hellur.jpg', 'image', 'Hellur'],
      ['media/gardur.mp4', 'video', undefined],
      ['media/plakat.jpg', 'image', undefined],
    ])
    expect(seed.media[0]?.path).toBe(join(dir, 'media/hellur.jpg'))
  })

  it('swaps photo paths and relation keys for what the API knows', async () => {
    await put('media/hellur.jpg', 'jpeg bytes')
    await put('services.json', [{ key: 'paving', data: { name: 'Hellulögn' } }])
    await put('projects.json', [
      {
        data: {
          title: 'Garður',
          services: ['paving'],
          photos: [{ kind: 'image', src: 'media/hellur.jpg', cover: true }],
        },
      },
    ])
    const seed = await loadSeed(cms, dir)
    const project = seed.documents.find((d) => d.type === 'projects')
    expect(
      project?.resolve({ media: (src) => `id:${src}`, relation: (to, key) => `${to}/${key}` }),
    ).toEqual({
      title: 'Garður',
      services: ['services/paving'],
      photos: [{ kind: 'image', mediaId: 'id:media/hellur.jpg', cover: true }],
    })
  })

  it('refuses a folder with every problem listed, before anything is written', async () => {
    await put('projects.json', [
      {
        key: 'one',
        data: {
          title: '',
          colour: 'green',
          services: ['nope'],
          photos: [{ kind: 'image', src: 'media/missing.jpg' }],
        },
        locales: { de: { title: 'Garten' }, en: { titel: 'Garden' } },
      },
    ])
    await put('services.json', [{ status: 'draft', data: { name: 'Hellulögn' } }])
    await put('settings.json', { data: {} })
    await put('pages/about.json', { data: {} })
    await put('team.json', [])
    await put('notes.txt', 'ignored')

    const issues = await issuesOf()
    const expected = [
      'projects.json[0].data.title',
      'projects.json[0].data.colour: unknown field',
      'projects.json[0].data.services.0: no services item with key "nope"',
      'projects.json[0].data.photos.0.src: no file media/missing.jpg',
      'projects.json[0].locales.de: unknown locale',
      'projects.json[0].locales.en.titel: unknown field',
      'services.json[0].status: services has no drafts',
      'settings.json.data.company',
      'pages/about.json: unknown page',
      'team.json: unknown collection or singleton',
    ]
    for (const issue of expected) {
      expect(issues).toContainEqual(expect.stringContaining(issue))
    }
    expect(issues).toHaveLength(expected.length)
  })

  it('refuses an alt text over the limit, also where the photo is used again', async () => {
    await put('media/hellur.jpg', 'jpeg bytes')
    const photo = (alt: string) => ({ kind: 'image', src: 'media/hellur.jpg', alt })
    await put('projects.json', [
      { data: { title: 'Garður', photos: [photo('a'.repeat(125)), photo('a'.repeat(126))] } },
    ])

    expect(await issuesOf()).toEqual([
      'projects.json[0].data.photos.1.alt: at most 125 characters, has 126',
    ])
  })

  it('refuses collections whose relations go round in a circle', async () => {
    const circular = defineCms({
      ...cms,
      collections: {
        a: { fields: { b: relation('b') } },
        b: { fields: { a: relation('a') } },
      },
      pages: {},
    })
    await put('a.json', [])
    const err: unknown = await loadSeed(circular, dir).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SeedError)
    expect((err as SeedError).issues).toEqual([expect.stringContaining('circle')])
  })
})
