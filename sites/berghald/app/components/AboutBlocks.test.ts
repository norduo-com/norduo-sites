import { describe, expect, it, vi } from 'vitest'

import { loadAboutBlocks } from './AboutBlocks'

vi.mock('@norduo/cms/server', () => ({
  listPublished: () => Promise.resolve([]),
  mediaByIds: (_db: unknown, ids: string[]) =>
    Promise.resolve(new Map(ids.map((id) => [id, { id }]))),
}))

describe('loadAboutBlocks', () => {
  it('gives a block it shares with other pages its photo', async () => {
    const [feature] = await loadAboutBlocks(
      undefined as never, // the database is mocked out above
      [{ type: 'feature', data: { image: { mediaId: 'a' } } }] as Parameters<
        typeof loadAboutBlocks
      >[1],
      'is',
      {},
      (link) => link,
    )
    expect(feature).toMatchObject({ type: 'feature', image: { id: 'a' } })
  })
})
