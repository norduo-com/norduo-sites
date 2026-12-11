import { type BlockConfig, mediaIdsOf } from '@norduo/cms'
import { Fragment } from 'react'

import { uniqueAnchors } from '../anchors'
import {
  type BlockContext,
  BLOCKS,
  entryOf,
  type RenderedBlock,
  type RenderOptions,
  type StoredBlock,
} from './blocks/registry'

export type { RenderedBlock, StoredBlock }

/**
 * Ids of the photos the blocks of a page use, to look up with `mediaByIds`. They are found
 * through each block's fields, so a new block with an `image()` needs nothing here. `defs` is
 * `cms.blocks`, passed in so the config stays out of the client.
 */
export function blockMediaIds(
  defs: Readonly<Record<string, BlockConfig>>,
  blocks: readonly StoredBlock[] = [],
): string[] {
  return blocks.flatMap((b) => {
    // A stored block may be of a type the config no longer has.
    const def = Object.hasOwn(defs, b.type) ? defs[b.type] : undefined
    return def ? mediaIdsOf(def.fields, b.data) : []
  })
}

/**
 * Turns a page's stored blocks into what the browser gets, through `BLOCKS`. `ctx` is what the
 * page looked up for them (`loadBlocks` in `blocks.server.ts` does it for a real page). A
 * stored block of a type the config no longer has is left out.
 */
export function renderBlocks(
  blocks: readonly StoredBlock[] = [],
  ctx: Partial<BlockContext> = {},
): RenderedBlock[] {
  const context: BlockContext = {
    marks: {},
    media: new Map(),
    href: (link) => link,
    // One for the whole page, so two headings with the same text never share an id.
    anchor: uniqueAnchors(),
    services: [],
    projects: [],
    team: [],
    equipment: [],
    paths: { services: '/', projects: '/' },
    ...ctx,
  }
  return blocks.flatMap((block) =>
    Object.hasOwn(BLOCKS, block.type) ? entryOf(block.type).load(block, context) : [],
  )
}

/** Whether a page places a block of this type, for pages that fall back to showing it alone. */
export function hasBlock(blocks: readonly RenderedBlock[], type: RenderedBlock['type']): boolean {
  return blocks.some((b) => b.type === type)
}

/**
 * Whether a block is running text: on the privacy and cookie pages these sit in the text column,
 * beside the contents list, and the other blocks follow below at full width.
 */
export function isProse(block: RenderedBlock): boolean {
  return entryOf(block.type).prose === true
}

/**
 * The blocks of a page, in the order editors set in Vefstjórn. A block whose items come from a
 * collection (Þjónustulisti, Verkefnalisti) is drawn by the page that loaded them and passed in
 * as a slot.
 */
export function Blocks({
  blocks,
  slots = {},
  inProse = false,
}: { blocks: readonly RenderedBlock[] } & Partial<RenderOptions>) {
  return blocks.map((block, i) => (
    <Fragment key={`${block.type}-${String(i)}`}>
      {entryOf(block.type).render(block, { slots, inProse })}
    </Fragment>
  ))
}
