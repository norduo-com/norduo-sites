import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadBlocks } from './blocks.server'

const { listPublished } = vi.hoisted(() => ({
  listPublished: vi.fn<(db: unknown, cms: unknown, type: string) => Promise<unknown[]>>(),
}))
vi.mock('@norduo/cms/server', () => ({
  listPublished,
  mediaByIds: (_db: unknown, ids: string[]) =>
    Promise.resolve(
      new Map(ids.map((id) => [id, { id, width: 1, height: 1, lqip: null, alt: null }])),
    ),
}))

const COLLECTIONS: Record<string, unknown[]> = {
  team: [
    {
      slug: 'a',
      data: { name: 'Prufa', phone: '555 0101', showPhone: 1, photo: { mediaId: 'p1' } },
    },
    { slug: 'b', data: { name: 'Prófi', phone: '555 0102', showPhone: 0 } },
  ],
  equipment: [{ slug: 'k', data: { name: 'Kranabíll', photo: { mediaId: 'p2' } } }],
  services: [
    { slug: 'hellulogn', data: { name: 'Hellulögn', showOnHome: 1, homeImage: { mediaId: 's1' } } },
    { slug: 'hledsla', data: { name: 'Hleðsla', showOnHome: 0 } },
  ],
  projects: [
    {
      slug: 'gardur',
      data: {
        title: 'Garður',
        showOnHome: 1,
        services: ['hellulogn'],
        photos: [{ kind: 'image', mediaId: 'c1' }],
      },
    },
  ],
}

const load = (blocks: unknown[], locale = 'is') =>
  loadBlocks(undefined as never, blocks as Parameters<typeof loadBlocks>[1], { locale })

beforeEach(() => {
  listPublished.mockReset()
  listPublished.mockImplementation((_db, _cms, type) => Promise.resolve(COLLECTIONS[type] ?? []))
})

describe('loadBlocks', () => {
  it('gives a feature its photo on any page', async () => {
    const [feature] = await load([{ type: 'feature', data: { image: { mediaId: 'a' } } }])
    expect(feature).toMatchObject({ type: 'feature', image: { id: 'a' } })
  })

  it('points the buttons of an English page at the English pages', async () => {
    const blocks = await load(
      [
        {
          type: 'intro',
          data: {
            body: [{ type: 'p', children: [{ text: 'Hello' }] }],
            button: { label: 'More', link: '/um-okkur' },
          },
        },
        { type: 'feature', data: { buttons: [{ label: 'Call', link: 'tel:+3545550000' }] } },
      ],
      'en',
    )
    expect(blocks[0]).toMatchObject({ button: { href: '/en/about' } })
    expect(blocks[1]).toMatchObject({ buttons: [{ href: 'tel:+3545550000' }] })
  })

  it('reads a collection only for a page that has a block showing it', async () => {
    await load([{ type: 'text', data: { heading: 'Halló' } }])
    expect(listPublished).not.toHaveBeenCalled()

    await load([{ type: 'team', data: {} }])
    expect(listPublished.mock.calls.map((c) => c[2])).toEqual(['team'])
  })

  it('lists the team without the phone of someone who keeps it hidden', async () => {
    const [team] = await load([{ type: 'team', data: { heading: 'Fólkið' } }])
    expect(team).toMatchObject({
      type: 'team',
      members: [{ name: 'Prufa', phone: '555 0101', photo: { id: 'p1' } }, { name: 'Prófi' }],
    })
    expect(JSON.stringify(team)).not.toContain('555 0102')
  })

  it('lists the equipment with its photos', async () => {
    const [equipment] = await load([{ type: 'equipment', data: {} }])
    expect(equipment).toMatchObject({
      type: 'equipment',
      items: [{ name: 'Kranabíll', photo: { id: 'p2' } }],
    })
  })

  it('fills the carousel and the recent projects on a page other than the home page', async () => {
    const [carousel, recent] = await load(
      [
        { type: 'servicesCarousel', data: { heading: 'Þjónusta' } },
        { type: 'recentProjects', data: { heading: 'Verkefni' } },
      ],
      'en',
    )
    expect(carousel).toMatchObject({
      href: '/en/services',
      services: [{ name: 'Hellulögn', href: '/en/services#hellulogn', image: { id: 's1' } }],
    })
    expect(recent).toMatchObject({
      href: '/en/projects',
      projects: [
        {
          title: 'Garður',
          href: '/en/projects/gardur',
          services: ['Hellulögn'],
          image: { id: 'c1' },
        },
      ],
    })
  })

  it('gives two text blocks with the same heading different ids', async () => {
    const blocks = await load([
      { type: 'text', data: { heading: 'Vafrakökur' } },
      { type: 'text', data: { heading: 'Vafrakökur' } },
      { type: 'cookieTable', data: { heading: 'Vafrakökur' } },
    ])
    expect(blocks.map((b) => ('id' in b ? b.id : undefined))).toEqual([
      'vafrakokur',
      'vafrakokur-2',
      'vafrakokur-3',
    ])
  })

  it('has nothing to show for a page that is not saved yet', async () => {
    expect(await loadBlocks(undefined as never, undefined, { locale: 'is' })).toEqual([])
  })
})
