import { inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'

import { siteMeta } from '../db/schema'
import { CONTENT_VERSION } from './content-version'
import { matchesRoute } from './route-match'

/*
 * The site lock: one row in `site_meta` closes a site's public pages until it is removed
 * (docs/ops.md, Lock a site). Vefstjórn only reads it; billing can write the same row later.
 */

export const LOCK_KEY = 'locked'

/** Set on every locked answer, so a deploy's smoke test can tell a lock from a broken site. */
export const LOCK_HEADER = 'x-site-locked'

/** What a page request needs to know before the cache, in one query. */
export async function siteState(
  db: D1Database,
): Promise<{ contentVersion: number; locked: boolean }> {
  const rows = await drizzle(db)
    .select()
    .from(siteMeta)
    .where(inArray(siteMeta.key, [CONTENT_VERSION, LOCK_KEY]))
  const values = new Map(rows.map((r) => [r.key, r.value]))
  return {
    contentVersion: values.get(CONTENT_VERSION) ?? 0,
    locked: Boolean(values.get(LOCK_KEY)),
  }
}

export async function isLocked(db: D1Database): Promise<boolean> {
  return (await siteState(db)).locked
}

/**
 * What a locked site's page handler still serves: Vefstjórn, and React Router's route
 * manifest, which Vefstjórn's own navigation can ask for. Anything else is closed.
 */
const OPEN_ROUTES = ['vefstjorn/*']
// The router answers the manifest on this exact path only, before it matches any route.
const MANIFEST_PATH = '/__manifest'

/**
 * A locked site's answer to a request for a public page, or null if the path stays open.
 * `page` draws the site's "temporarily closed" page, served in place with 503 and noindex.
 * Never stored by the edge or a browser, so lock and unlock both take effect at once.
 */
export async function lockedResponse(
  request: Request,
  page: () => Promise<string>,
): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  if (pathname === MANIFEST_PATH || matchesRoute(pathname, OPEN_ROUTES)) return null

  const headers = {
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex',
    [LOCK_HEADER]: '1',
  }
  // A tab that was open before the lock asks for a page's data (React Router): send it to a
  // full load of that page, which shows the closed page.
  if (pathname.endsWith('.data')) {
    const path = pathname.replace(/(_|_root)?\.data$/, '').replace(/^\/*/, '/')
    return new Response(null, {
      status: 204,
      headers: { ...headers, 'x-remix-redirect': path, 'x-remix-reload-document': 'true' },
    })
  }
  return new Response(request.method === 'HEAD' ? null : await page(), {
    status: 503,
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  })
}
