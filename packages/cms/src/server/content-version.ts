import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'

import { siteMeta } from '../db/schema'

/* The content version goes up on every content write. The site's edge cache keys pages on it. */

const CONTENT_VERSION = 'content_version'

export async function contentVersion(db: D1Database): Promise<number> {
  const row = await drizzle(db)
    .select({ value: siteMeta.value })
    .from(siteMeta)
    .where(eq(siteMeta.key, CONTENT_VERSION))
    .get()
  return row?.value ?? 0
}

/** A statement, so it can go in the same batch as the write it announces. */
export function bumpContentVersion(db: ReturnType<typeof drizzle>) {
  return db
    .insert(siteMeta)
    .values({ key: CONTENT_VERSION, value: 1 })
    .onConflictDoUpdate({ target: siteMeta.key, set: { value: sql`${siteMeta.value} + 1` } })
}
