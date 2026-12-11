import { Hono } from 'hono'

import type { CmsConfig } from '../define'
import { type ShareImageSpec, shareKey, sharePath, type ShareShown } from '../share'
import type { CmsBindings } from './bindings'
import { listPublished } from './read'

/*
 * Share images (issue #47). A site hands `createCmsApi` a `ShareImageHook`: what an image
 * shows (`spec`, shared with its loaders) and how to draw it (`render`, which owns the layout,
 * the font and the Images binding calls). The CMS decides when: after a save, once any
 * translation is done, each published locale gets its image unless that key already exists.
 * A failed render only logs; the page then falls back to the cover or the site's default.
 */

export type ShareBindings = Pick<CmsBindings, 'DB' | 'MEDIA' | 'IMAGES'>

export interface ShareRenderInput extends ShareShown {
  /** The site's own origin, for assets (fonts) the Images binding fetches by URL. */
  origin: string
  env: ShareBindings
}

export interface ShareImageHook {
  spec: ShareImageSpec
  /** The finished JPEG. */
  render(input: ShareRenderInput): Promise<Uint8Array>
}

/** What an item's image shows in one locale: its data, with the relation's names looked up. */
async function describeItem(
  config: CmsConfig,
  db: D1Database,
  spec: ShareImageSpec,
  locale: string,
  data: Record<string, unknown>,
): Promise<ShareShown | null> {
  const { labels } = spec
  let names: string[] = []
  const slugs = labels ? data[labels.field] : undefined
  if (labels && Array.isArray(slugs) && slugs.length > 0) {
    const all = await listPublished(db, config, labels.collection, {
      fields: [labels.from],
      locale,
    })
    const byslug = new Map(all.map((r) => [r.slug, r.data[labels.from]]))
    names = slugs.flatMap((s) => {
      const name = typeof s === 'string' ? byslug.get(s) : undefined
      return typeof name === 'string' && name ? [name] : []
    })
  }
  return spec.describe(data, names)
}

/** Makes the missing share images of one published item, default locale first. */
export async function makeShareImages(
  config: CmsConfig,
  env: ShareBindings,
  hook: ShareImageHook,
  item: { type: string; slug: string },
  origin: string,
): Promise<void> {
  const { spec } = hook
  if (!spec.collections.includes(item.type)) return
  const locales = [
    config.site.defaultLocale,
    ...config.site.locales.filter((l) => l !== config.site.defaultLocale),
  ]
  for (const locale of locales) {
    try {
      const [row] = await listPublished(env.DB, config, item.type, {
        fields: spec.fields,
        locale,
        slug: item.slug,
      })
      const shown = row && (await describeItem(config, env.DB, spec, locale, row.data))
      if (!shown) continue
      const key = shareKey(spec, { ...item, locale }, shown)
      if (await env.MEDIA.head(key)) continue
      const bytes = await hook.render({ ...shown, origin, env })
      await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
    } catch (error) {
      console.warn('share image failed', { ...item, locale, error: String(error) })
    }
  }
}

/**
 * Makes the missing images an item's change affects: its own, and, when it is what other items
 * show as their label (a service renamed), those items'. A changed name changes their key.
 */
export async function makeShareImagesFor(
  config: CmsConfig,
  env: ShareBindings,
  hook: ShareImageHook,
  item: { type: string; slug: string },
  origin: string,
): Promise<void> {
  await makeShareImages(config, env, hook, item, origin)
  const { spec } = hook
  const labels = spec.labels
  if (labels?.collection !== item.type) return
  const { field } = labels
  for (const type of spec.collections) {
    const all = await listPublished(env.DB, config, type, { fields: [field] })
    for (const other of all) {
      const used = other.data[field]
      if (Array.isArray(used) && used.includes(item.slug))
        await makeShareImages(config, env, hook, { type, slug: other.slug }, origin)
    }
  }
}

/**
 * The path of an item's share image if it has been made, else null, so a loader never
 * points `og:image` at a file that isn't there. One R2 HEAD; pages are cached at the edge.
 */
export async function shareImagePath(
  env: Pick<ShareBindings, 'DB' | 'MEDIA'>,
  config: CmsConfig,
  spec: ShareImageSpec,
  item: { type: string; slug: string; locale: string },
  data: Record<string, unknown>,
): Promise<string | null> {
  const shown = await describeItem(config, env.DB, spec, item.locale, data)
  if (!shown) return null
  const key = shareKey(spec, item, shown)
  return (await env.MEDIA.head(key)) ? sharePath(key) : null
}

const FILE = /^[a-z0-9-]+\.[a-z]{2}\.[0-9a-f]{8}\.jpg$/

/**
 * `/share/<type>/<slug>.<locale>.<hash>.jpg`: an image made at publish. The key carries a
 * hash of its content, so a hit is immutable; a miss is a plain 404 that is never cached.
 * A site mounts it, e.g. `app.route('/share', createShareRoute())`.
 */
export function createShareRoute() {
  const app = new Hono<{ Bindings: { MEDIA: R2Bucket } }>()
  app.get('/:type/:file', async (c) => {
    const { type, file } = c.req.param()
    if (!/^[a-z0-9-]+$/.test(type) || !FILE.test(file)) return c.notFound()
    const object = await c.env.MEDIA.get(`share/${type}/${file}`)
    if (!object) return c.notFound()
    return new Response(object.body, {
      headers: {
        'content-type': 'image/jpeg',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  })
  return app
}
