import { describe, expect, it } from 'vitest'

import cms from '../../cms.config'
import { blockMediaIds, hasBlock, renderBlocks } from './Blocks'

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
