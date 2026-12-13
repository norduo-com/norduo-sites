import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'

import { siteMeta } from '../db/schema'

/* The content version goes up on every content write. The site's edge cache keys pages on it. */

export const CONTENT_VERSION = 'content_version'

export async function contentVersion(db: D1Database): Promise<number> {
  const row = await drizzle(db)
    .select({ value: siteMeta.value })
    .from(siteMeta)
    .where(eq(siteMeta.key, CONTENT_VERSION))
    .get()
  return row?.value ?? 0
}

type Db = ReturnType<typeof drizzle>

const addOne = { target: siteMeta.key, set: { value: sql`${siteMeta.value} + 1` } }

/** A statement, so it can go in the same batch as the write it announces. */
export function bumpContentVersion(db: Db) {
  return db.insert(siteMeta).values({ key: CONTENT_VERSION, value: 1 }).onConflictDoUpdate(addOne)
}

/**
 * `bumpContentVersion` for a guarded write that may match no row: put it right after that
 * write in the same batch, and it only counts if the write changed something (`changes()`).
 */
export function bumpContentVersionIfChanged(db: Db) {
  return db
    .insert(siteMeta)
    .select(sql`select ${CONTENT_VERSION}, 1 where changes() > 0`)
    .onConflictDoUpdate(addOne)
}
