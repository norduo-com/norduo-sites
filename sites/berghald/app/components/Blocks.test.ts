import { describe, expect, it } from 'vitest'

import cms from '../../cms.config'
import { blockMediaIds, hasBlock, isProse, renderBlocks } from './Blocks'
import { BLOCKS } from './blocks/registry'

type Stored = Parameters<typeof renderBlocks>[0]

describe('the block registry', () => {
  it('has an entry for every block type in the config, and nothing else', () => {
    expect(Object.keys(BLOCKS).sort()).toEqual(Object.keys(cms.blocks).sort())
  })

  it('names the blocks that are running text', () => {
    const prose = Object.keys(BLOCKS).filter(
      (type) => BLOCKS[type as keyof typeof BLOCKS].prose === true,
    )
    expect(prose.sort()).toEqual(['cookieTable', 'text'])
  })

  it('tells running text from the other blocks', () => {
    const [text, form] = renderBlocks([
      { type: 'text', data: { heading: 'Halló' } },
      { type: 'quoteForm', data: {} },
    ] as Stored)
    expect(text && isProse(text)).toBe(true)
    expect(form && isProse(form)).toBe(false)
  })
})

describe('renderBlocks outside the page a block was built for', () => {
  const ctx = {
    media: new Map([['a', { id: 'a', width: 1, height: 1, lqip: null, alt: null }]]),
    href: (link: string) => `/en${link}`,
    services: [{ slug: 's', name: 'Hellulögn', image: null, href: '/thjonusta#s' }],
    projects: [
      { slug: 'p', title: 'Garður', image: null, services: [], items: 0, href: '/verkefni/p' },
    ],
    team: [{ slug: 't', name: 'Prufa', photo: null }],
    equipment: [{ slug: 'e', name: 'Kranabíll', photo: null }],
  }
  const stored = [
    {
      type: 'feature',
      data: { image: { mediaId: 'a' }, buttons: [{ label: 'Meira', link: '/um' }] },
    },
    {
      type: 'intro',
      data: {
        body: [{ type: 'p', children: [{ text: 'Halló' }] }],
        button: { label: 'Meira', link: '/um' },
      },
    },
    {
      type: 'story',
      data: { image1: { mediaId: 'a' }, button: { label: 'Sjá', link: '/verkefni' } },
    },
    { type: 'values', data: {} },
    { type: 'team', data: {} },
    { type: 'equipment', data: {} },
    { type: 'servicesCarousel', data: {} },
    { type: 'recentProjects', data: {} },
  ] as unknown as Stored

  it('gives a feature its photo and every button its link in the locale', () => {
    const blocks = renderBlocks(stored, ctx)
    expect(blocks.find((b) => b.type === 'feature')).toMatchObject({
      image: { id: 'a' },
      buttons: [{ label: 'Meira', href: '/en/um' }],
    })
    expect(blocks.find((b) => b.type === 'intro')).toMatchObject({
      button: { href: '/en/um' },
    })
    expect(blocks.find((b) => b.type === 'story')).toMatchObject({
      images: [{ id: 'a' }],
      button: { href: '/en/verkefni' },
    })
  })

  it('keeps every block of the config, wherever it is', () => {
    expect(renderBlocks(stored, ctx).map((b) => b.type)).toEqual([
      'feature',
      'intro',
      'story',
      'values',
      'team',
      'equipment',
      'servicesCarousel',
      'recentProjects',
    ])
  })

  it('leaves a list block out while it has nothing to list', () => {
    expect(renderBlocks(stored).map((b) => b.type)).toEqual([
      'feature',
      'intro',
      'story',
      'values',
      'team',
      'equipment',
    ])
  })

  it('leaves out a stored block of a type the config no longer has', () => {
    expect(renderBlocks([{ type: 'gone', data: {} }] as unknown as Stored)).toEqual([])
  })

  it('gives each heading on the page its own id, whatever the blocks are', () => {
    const blocks = renderBlocks([
      { type: 'text', data: { heading: 'Vafrakökur' } },
      { type: 'cookieTable', data: { heading: 'Vafrakökur' } },
      { type: 'text', data: { heading: 'Vafrakökur' } },
    ] as Stored)
    expect(blocks.map((b) => ('id' in b ? b.id : undefined))).toEqual([
      'vafrakokur',
      'vafrakokur-2',
      'vafrakokur-3',
    ])
  })

  it('draws the thank-you steps as their own block type', () => {
    const blocks = renderBlocks([
      { type: 'steps', data: { steps: [{ title: 'A' }] } },
      { type: 'nextSteps', data: { steps: [{ title: 'B' }] } },
    ] as Stored)
    expect(blocks.map((b) => b.type)).toEqual(['steps', 'nextSteps'])
  })
})

describe('blockMediaIds', () => {
  it('finds the photos of any block through its fields', () => {
    const blocks = [
      { type: 'feature', data: { image: { mediaId: 'a' } } },
      { type: 'text', data: { heading: 'Halló' } },
      { type: 'story', data: { image1: { mediaId: 'b' }, image3: { mediaId: 'c' } } },
    ] as Parameters<typeof blockMediaIds>[1]
    expect(blockMediaIds(cms.blocks, blocks)).toEqual(['a', 'b', 'c'])
  })

  it('skips a stored block of a type the config no longer has', () => {
    const blocks = [{ type: 'gone', data: { image: { mediaId: 'a' } } }] as unknown as Parameters<
      typeof blockMediaIds
    >[1]
    expect(blockMediaIds(cms.blocks, blocks)).toEqual([])
  })
})

describe('renderBlocks buttons', () => {
  const render = (link: string | undefined) =>
    renderBlocks([
      {
        type: 'intro',
        data: {
          body: [{ type: 'paragraph', children: [{ text: 'Halló' }] }],
          button: { label: 'Meira', link },
        },
      },
      {
        type: 'feature',
        data: { buttons: [{ label: 'Hringdu', link }] },
      },
    ] as unknown as Parameters<typeof renderBlocks>[0])

  it('keeps a safe link in the intro and feature blocks', () => {
    const [intro, feature] = render('/um-okkur')
    expect(intro).toMatchObject({ button: { label: 'Meira', href: '/um-okkur' } })
    expect(feature).toMatchObject({ buttons: [{ label: 'Hringdu', href: '/um-okkur' }] })
  })

  it('drops a link with any other scheme, as saved before links were validated', () => {
    const [intro, feature] = render('javascript:alert(1)')
    expect(intro).toMatchObject({ button: undefined })
    expect(feature).toMatchObject({ buttons: [] })
  })
})

describe('hasBlock', () => {
  it('finds a projectList block among the rendered blocks', () => {
    const blocks = renderBlocks([
      { type: 'text', data: { heading: 'Halló' } },
      { type: 'projectList', data: {} },
    ] as Parameters<typeof renderBlocks>[0])
    expect(hasBlock(blocks, 'projectList')).toBe(true)
  })

  it('is false for a saved page with no projectList block, so the list shows alone', () => {
    const blocks = renderBlocks([{ type: 'text', data: { heading: 'Halló' } }] as Parameters<
      typeof renderBlocks
    >[0])
    expect(hasBlock(blocks, 'projectList')).toBe(false)
  })

  it('is false for a page with no blocks at all', () => {
    expect(hasBlock(renderBlocks([]), 'projectList')).toBe(false)
    expect(hasBlock(renderBlocks(undefined), 'projectList')).toBe(false)
  })
})
