import { sql } from 'drizzle-orm'

import { documents } from '../db/schema'
import type { Db } from './types'

/*
 * Optimistic concurrency for the writes that read a document first and write it later (saves
 * and photo deletes). D1 runs a batch as one transaction, but what was read before the batch
 * is not part of it. So a batch starts with `unlessChanged`: it fails, and D1 rolls the whole
 * batch back, if any row it read has been written since.
 */

/** One row as it was read: `at` is its `updated_at`, or null when it didn't exist. */
export interface Seen {
  type: string
  slug: string
  locale: string
  at: Date | null
}

/** What SQLite says when `abs()` is given its smallest integer: the guard's way to fail. */
const ABORT = 'integer overflow'

/**
 * A batch statement that fails unless every row in `seen` is still as it was read. Put it
 * first in the batch. One bound parameter however many rows: D1 allows 100 per statement.
 */
export function unlessChanged(db: Db, seen: Seen[]) {
  const rows = JSON.stringify(
    seen.map((s) => ({
      type: s.type,
      slug: s.slug,
      locale: s.locale,
      at: s.at?.getTime() ?? null,
    })),
  )
  const same = sql`select 1 from ${documents} d where d.type = json_extract(e.value, '$.type')
    and d.slug = json_extract(e.value, '$.slug') and d.locale = json_extract(e.value, '$.locale')`
  return db
    .select({ abort: sql`abs(-9223372036854775808)` })
    .from(sql`json_each(${rows}) e`)
    .where(
      sql`not (
        (json_extract(e.value, '$.at') is null and not exists (${same}))
        or exists (${same} and d.updated_at = json_extract(e.value, '$.at'))
      )`,
    )
}

/** True if `err` is `unlessChanged` failing, however deep the driver wrapped it. */
export function isConflict(err: unknown): boolean {
  for (let e = err; e instanceof Error; e = e.cause) if (e.message.includes(ABORT)) return true
  return false
}

/**
 * A timestamp for a write that is later than every row it replaces, so a version never
 * repeats when two saves land in the same millisecond.
 */
export function nextVersion(seen: Seen[]): Date {
  const latest = Math.max(0, ...seen.map((s) => s.at?.getTime() ?? 0))
  return new Date(Math.max(Date.now(), latest + 1))
}
