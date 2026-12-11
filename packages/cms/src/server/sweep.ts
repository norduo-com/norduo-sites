import { drizzle } from 'drizzle-orm/d1'

import { media } from '../db/schema'
import type { CmsBindings } from './bindings'

/**
 * Nightly sweeper for storage cruft (issue #123). R2 and D1 writes aren't atomic (see the
 * order in `media.ts`), and an abandoned video upload leaves `media/<id>.mp4` with no row
 * at all, so objects under `media/` with no `media` row are deleted once they are old enough
 * that no upload can still be on its way to creating the row.
 *
 * Only `media/` is touched: `backups/` and `tmp/` have their own lifecycle rules.
 */
const PREFIX = 'media/'
const MIN_AGE_MS = 24 * 60 * 60 * 1000

export type SweepBindings = Pick<CmsBindings, 'DB' | 'MEDIA'>

/** Deletes `media/` objects older than a day that no `media` row points at; returns how many. */
export async function sweepOrphanMedia(env: SweepBindings, now = new Date()): Promise<number> {
  // Only the keys, so a big library costs next to no memory.
  const rows = await drizzle(env.DB).select({ key: media.key }).from(media)
  const known = new Set(rows.map((r) => r.key))
  const cutoff = now.getTime() - MIN_AGE_MS

  let deleted = 0
  let cursor: string | undefined
  do {
    const page = await env.MEDIA.list({ prefix: PREFIX, cursor })
    const orphans = page.objects
      .filter((o) => o.uploaded.getTime() < cutoff && !known.has(o.key))
      .map((o) => o.key)
    if (orphans.length) {
      await env.MEDIA.delete(orphans)
      deleted += orphans.length
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)

  console.log('mediaSweep', { deleted })
  return deleted
}
