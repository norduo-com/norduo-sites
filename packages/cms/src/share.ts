/*
 * Share images (issue #47): one picture per published item and locale, made when the item is
 * published and stored in R2 under a key that carries a hash of what the picture shows. A
 * changed title or cover gives a new key, so the URL can be cached forever and social
 * platforms never keep a stale image. This file is the part the site's loaders share with
 * the server (no bindings here); the rest is `server/share.ts`.
 */

/** What a site says about its share images, for the collections that have them. */
export interface ShareImageSpec {
  /** Collections whose published items get an image. */
  collections: readonly string[]
  /** Fields `describe` reads. */
  fields: readonly string[]
  /** Bump when the layout changes, so every image is made again under a new key. */
  version: string
  /** What the picture shows, from an item's data in one locale; null for no picture. */
  describe(data: Record<string, unknown>): { title: string; coverId: string | null } | null
}

/** 32-bit FNV-1a as 8 hex digits: enough to tell two versions of one item apart. */
function fnv(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** R2 key of an item's image in one locale; changes with the layout version and content. */
export function shareKey(
  spec: Pick<ShareImageSpec, 'version'>,
  item: { type: string; slug: string; locale: string },
  shown: { title: string; coverId: string | null },
): string {
  const hash = fnv(JSON.stringify([spec.version, shown.title, shown.coverId]))
  return `share/${item.type}/${item.slug}.${item.locale}.${hash}.jpg`
}

/** The public path of a key, served by `createShareRoute`. */
export const sharePath = (key: string) => `/${key}`
