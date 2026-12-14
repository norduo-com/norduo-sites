import { and, count, desc, eq, inArray } from 'drizzle-orm'

import { documents, siteMeta } from '../db/schema'
import type { CmsConfig } from '../define'
import { LOCK_KEY } from './lock'
import { type Db, PAGES_TYPE } from './types'

/** Yfirlit: the latest edits and how many items of each collection are Birt or Drög. */
export interface Overview {
  /** The site's public pages are closed (`lock.ts`), so Yfirlit says so. */
  locked: boolean
  recent: {
    type: string
    slug: string
    status: 'draft' | 'published'
    /** A collection item's `titleField`; null for singletons, pages and untitled items. */
    title: string | null
    updatedAt: number
  }[]
  counts: Record<string, { published: number; draft: number }>
}

export const RECENT_EDITS = 8

/**
 * Reads only default-locale rows: the other locales are rewritten by machine translation
 * after every save and nightly, so their `updatedAt` doesn't say when an editor was there.
 */
export async function getOverview(db: Db, config: CmsConfig): Promise<Overview> {
  const inDefault = eq(documents.locale, config.site.defaultLocale)
  const collections = Object.keys(config.collections)
  // A type the config dropped has no screen to link to.
  const types = [
    ...collections,
    ...Object.keys(config.singletons ?? {}),
    ...(Object.keys(config.pages ?? {}).length ? [PAGES_TYPE] : []),
  ]
  const [lock, rows, totals] = await Promise.all([
    db.select({ value: siteMeta.value }).from(siteMeta).where(eq(siteMeta.key, LOCK_KEY)).get(),
    db
      .select({
        type: documents.type,
        slug: documents.slug,
        status: documents.status,
        data: documents.data,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(and(inDefault, inArray(documents.type, types)))
      .orderBy(desc(documents.updatedAt))
      .limit(RECENT_EDITS),
    collections.length
      ? db
          .select({ type: documents.type, status: documents.status, n: count() })
          .from(documents)
          .where(and(inDefault, inArray(documents.type, collections)))
          .groupBy(documents.type, documents.status)
      : [],
  ])

  const titleOf = (type: string, data: Record<string, unknown>) => {
    const field = Object.hasOwn(config.collections, type)
      ? config.collections[type]?.titleField
      : undefined
    const value = field ? data[field] : undefined
    return typeof value === 'string' && value ? value : null
  }
  const counts = Object.fromEntries(collections.map((c) => [c, { published: 0, draft: 0 }]))
  for (const { type, status, n } of totals) {
    const entry = counts[type]
    if (entry) entry[status] = n
  }
  return {
    locked: Boolean(lock?.value),
    recent: rows.map((r) => ({
      type: r.type,
      slug: r.slug,
      status: r.status,
      title: titleOf(r.type, r.data),
      updatedAt: r.updatedAt.getTime(),
    })),
    counts,
  }
}
