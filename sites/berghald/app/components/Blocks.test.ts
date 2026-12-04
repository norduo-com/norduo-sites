import { describe, expect, it } from 'vitest'

import { hasBlock, renderBlocks } from './Blocks'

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
