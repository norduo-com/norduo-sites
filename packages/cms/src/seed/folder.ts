import { access, readdir, readFile } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'

import { type CmsConfig, pageFields, PAGES_SCREEN } from '../define'
import { type BlockConfig, type Field, type Fields, schemaOf } from '../fields'
import { ALT_MAX } from '../media'

/*
 * A seed folder: one JSON file per collection, singleton and page, shaped like the site's
 * `cms.config.ts`, plus the photos and videos they use under `media/`.
 *
 *   <collection>.json  [{ "key"?, "status"?, "data": {…}, "locales"?: { "en": {…} } }, …]
 *   <singleton>.json   { "data": {…}, "locales"?: {…} }
 *   pages/<page>.json  { "data": {…}, "locales"?: {…} }
 *
 * In `data`, a photo is `{ "src": "media/x.jpg", "alt"? }` instead of `{ "mediaId" }` (gallery
 * items too; a video is `{ "kind": "video", "src": "media/x.mp4", "poster"? }`), and a
 * relation names the other item's `key`. `locales` holds texts already written in another
 * locale; they are saved as written by hand. Everything is checked before anything is written.
 */

export class SeedError extends Error {
  constructor(readonly issues: string[]) {
    super(`The seed folder has ${String(issues.length)} problem(s):\n${issues.join('\n')}`)
  }
}

/** How a document's references become what the API stores. */
export interface Resolver {
  media: (src: string) => string
  relation: (to: string, key: string) => string
}

export interface SeedDocument {
  type: string
  /** The singleton's or page's name; null for a collection item (the API makes its id). */
  slug: string | null
  /** A collection item's key, for relations to it. */
  key: string | undefined
  status: 'draft' | 'published'
  /** Texts in other locales, by locale, as `data` holds them. */
  locales: Record<string, Record<string, unknown>>
  /** The data with photo paths and relation keys swapped for ids. */
  resolve: (resolver: Resolver) => Record<string, unknown>
}

export interface SeedMedia {
  /** As written in the seed, e.g. "media/hellur.jpg". */
  src: string
  /** Absolute path on disk. */
  path: string
  kind: 'image' | 'video'
  /** The first alt text given for it. */
  alt: string | undefined
}

export interface Seed {
  /** In write order: collections that others relate to first, then singletons, then pages. */
  documents: SeedDocument[]
  media: SeedMedia[]
}

type Json = Record<string, unknown>
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

type Nested = Field & {
  fields?: Fields
  blocks?: Record<string, BlockConfig>
  to?: string
  many?: boolean
}

interface Walk {
  /** Called for each value with its dotted path and, for refs, what it refers to. */
  onUnknown: (path: string) => void
  onMedia: (path: string, src: unknown, kind: SeedMedia['kind'], alt: unknown) => string
  onRelation: (path: string, to: string, key: unknown) => string
}

/** A photo or video value with `src` → the same with `mediaId`. */
function mediaValue(value: unknown, path: string, kind: SeedMedia['kind'], walk: Walk): unknown {
  if (!isRecord(value)) return value
  const { src, ...rest } = value
  return { ...rest, mediaId: walk.onMedia(`${path}.src`, src, kind, value.alt) }
}

function mapField(field: Field, value: unknown, path: string, walk: Walk): unknown {
  if (value === undefined) return value
  const nested = field as Nested
  const list = Array.isArray(value) ? (value as unknown[]) : null
  switch (field.kind) {
    case 'image':
      return mediaValue(value, path, 'image', walk)
    case 'gallery':
      return list
        ? list.map((item, i) => {
            if (!isRecord(item) || item.kind === 'embed') return item
            const at = `${path}.${String(i)}`
            if (item.kind === 'video') {
              const video = mediaValue(item, at, 'video', walk) as Json
              return item.poster === undefined
                ? video
                : { ...video, poster: mediaValue(item.poster, `${at}.poster`, 'image', walk) }
            }
            return mediaValue(item, at, 'image', walk)
          })
        : value
    case 'relation': {
      const to = nested.to ?? ''
      if (list) return list.map((key, i) => walk.onRelation(`${path}.${String(i)}`, to, key))
      return walk.onRelation(path, to, value)
    }
    case 'group':
    case 'seo':
      return nested.fields && isRecord(value) ? mapFields(nested.fields, value, path, walk) : value
    case 'repeater':
      return list
        ? list.map((item, i) =>
            nested.fields && isRecord(item)
              ? mapFields(nested.fields, item, `${path}.${String(i)}`, walk)
              : item,
          )
        : value
    case 'blocks':
      return list
        ? list.map((item, i) => {
            if (!isRecord(item) || typeof item.type !== 'string' || !isRecord(item.data))
              return item
            const def =
              nested.blocks && Object.hasOwn(nested.blocks, item.type)
                ? nested.blocks[item.type]
                : undefined
            const at = `${path}.${String(i)}`
            for (const key of Object.keys(item))
              if (key !== 'type' && key !== 'data') walk.onUnknown(`${at}.${key}`)
            return def
              ? { ...item, data: mapFields(def.fields, item.data, `${at}.data`, walk) }
              : item
          })
        : value
    default:
      return value
  }
}

function mapFields(fields: Fields, data: Json, path: string, walk: Walk): Json {
  const out: Json = {}
  for (const [name, value] of Object.entries(data)) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (!field) {
      walk.onUnknown(`${path}.${name}`)
      continue
    }
    out[name] = mapField(field, value, `${path}.${name}`, walk)
  }
  return out
}

/** Collections in an order where each comes after the ones its relations point to. */
function writeOrder(config: CmsConfig): string[] | null {
  const targets = (fields: Fields): string[] =>
    Object.values(fields).flatMap((f) => {
      const n = f as Nested
      if (f.kind === 'relation' && n.to) return [n.to]
      return [
        ...(n.fields ? targets(n.fields) : []),
        ...Object.values(n.blocks ?? {}).flatMap((b) => targets(b.fields)),
      ]
    })
  const order: string[] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (name: string): boolean => {
    if (state.get(name) === 'done') return true
    if (state.get(name) === 'visiting') return false
    state.set(name, 'visiting')
    // Includes its own name when items relate to each other: that is a circle too.
    for (const dep of targets(config.collections[name]?.fields ?? {}))
      if (Object.hasOwn(config.collections, dep) && !visit(dep)) return false
    state.set(name, 'done')
    order.push(name)
    return true
  }
  for (const name of Object.keys(config.collections)) if (!visit(name)) return null
  return order
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

async function readJson(path: string, file: string, issues: string[]): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (err) {
    issues.push(`${file}: ${err instanceof Error ? err.message : String(err)}`)
    return undefined
  }
}

interface Entry {
  file: string
  at: string
  type: string
  slug: string | null
  fields: Fields
  raw: unknown
  drafts: boolean
}

/** Reads and checks a seed folder. Throws `SeedError` listing every problem. */
export async function loadSeed(config: CmsConfig, dir: string): Promise<Seed> {
  const issues: string[] = []
  const order = writeOrder(config)
  if (!order) throw new SeedError(['The collections’ relations go round in a circle'])

  const singletons = config.singletons ?? {}
  const pages = config.pages ?? {}
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'))
  const pageFiles = (await exists(join(dir, PAGES_SCREEN)))
    ? (await readdir(join(dir, PAGES_SCREEN))).filter((f) => f.endsWith('.json'))
    : []

  const entries: Entry[] = []
  for (const file of files) {
    const type = file.slice(0, -'.json'.length)
    const raw = await readJson(join(dir, file), file, issues)
    if (raw === undefined) continue
    if (Object.hasOwn(config.collections, type)) {
      if (!Array.isArray(raw)) {
        issues.push(`${file}: must be a list of items`)
        continue
      }
      const collection = config.collections[type]
      raw.forEach((item: unknown, i) => {
        entries.push({
          file,
          at: `${file}[${String(i)}]`,
          type,
          slug: null,
          fields: collection?.fields ?? {},
          raw: item,
          drafts: collection?.drafts === true,
        })
      })
    } else if (Object.hasOwn(singletons, type)) {
      const fields = singletons[type]?.fields ?? {}
      entries.push({ file, at: file, type, slug: type, fields, raw, drafts: false })
    } else {
      issues.push(`${file}: unknown collection or singleton`)
    }
  }
  for (const name of pageFiles) {
    const file = `${PAGES_SCREEN}/${name}`
    const page = name.slice(0, -'.json'.length)
    if (!Object.hasOwn(pages, page)) {
      issues.push(`${file}: unknown page`)
      continue
    }
    const raw = await readJson(join(dir, file), file, issues)
    if (raw === undefined) continue
    const fields = pageFields(config, page)
    entries.push({ file, at: file, type: PAGES_SCREEN, slug: page, fields, raw, drafts: false })
  }

  // Keys of each collection's items, for relations.
  const keys = new Map<string, Set<string>>()
  for (const e of entries) {
    if (e.slug !== null || !isRecord(e.raw) || e.raw.key === undefined) continue
    const set = keys.get(e.type) ?? new Set()
    if (typeof e.raw.key !== 'string' || !e.raw.key) issues.push(`${e.at}.key: must be text`)
    else if (set.has(e.raw.key)) issues.push(`${e.at}.key: "${e.raw.key}" is used twice`)
    else set.add(e.raw.key)
    keys.set(e.type, set)
  }

  const media = new Map<string, SeedMedia>()
  const checks: Promise<void>[] = []
  const root = normalize(dir + sep)
  const checking = (at: string): Walk => ({
    onUnknown: (path) => issues.push(`${at}${path}: unknown field`),
    onMedia: (path, src, kind, alt) => {
      if (typeof src !== 'string' || !src) {
        issues.push(`${at}${path}: a path under media/ is needed`)
        return 'missing'
      }
      const full = normalize(join(dir, src))
      if (!full.startsWith(root)) {
        issues.push(`${at}${path}: ${src} is outside the seed folder`)
        return 'missing'
      }
      // The API would refuse it only after the uploads had started.
      if (typeof alt === 'string' && alt.trim().length > ALT_MAX)
        issues.push(
          `${at}${path.replace(/\.src$/, '.alt')}: at most ${String(ALT_MAX)} characters, has ${String(alt.trim().length)}`,
        )
      const known = media.get(src)
      if (known) {
        if (known.kind !== kind) issues.push(`${at}${path}: ${src} is used as a photo and a video`)
        known.alt ??= typeof alt === 'string' && alt ? alt : undefined
      } else {
        media.set(src, {
          src,
          path: full,
          kind,
          alt: typeof alt === 'string' && alt ? alt : undefined,
        })
        checks.push(
          exists(full).then((ok) => {
            if (!ok) issues.push(`${at}${path}: no file ${src}`)
          }),
        )
      }
      return `media:${src}`
    },
    onRelation: (path, to, key) => {
      if (typeof key !== 'string' || !keys.get(to)?.has(key))
        issues.push(`${at}${path}: no ${to} item with key "${String(key)}"`)
      return `${to}:${String(key)}`
    },
  })

  const documents: (SeedDocument & { rank: number })[] = []
  for (const e of entries) {
    if (!isRecord(e.raw) || !isRecord(e.raw.data)) {
      issues.push(`${e.at}: needs a "data" object`)
      continue
    }
    const { key, status, data, locales = {}, ...rest } = e.raw
    for (const name of Object.keys(rest)) issues.push(`${e.at}.${name}: unknown field`)
    if (e.slug !== null && key !== undefined) issues.push(`${e.at}.key: only collection items`)
    if (status !== undefined && status !== 'draft' && status !== 'published')
      issues.push(`${e.at}.status: must be "draft" or "published"`)
    else if (status === 'draft' && !e.drafts) issues.push(`${e.at}.status: ${e.type} has no drafts`)

    const placeholder = mapFields(e.fields, data, '.data', checking(e.at))
    const parsed = schemaOf(e.fields).safeParse(placeholder)
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        issues.push(`${e.at}.data.${issue.path.map(String).join('.')}: ${issue.message}`)
    }

    const other: Record<string, Json> = {}
    if (!isRecord(locales)) issues.push(`${e.at}.locales: must be an object`)
    else {
      for (const [locale, value] of Object.entries(locales)) {
        if (locale === config.site.defaultLocale || !config.site.locales.includes(locale)) {
          issues.push(`${e.at}.locales.${locale}: unknown locale`)
        } else if (!isRecord(value)) {
          issues.push(`${e.at}.locales.${locale}: must be an object`)
        } else {
          // Only translatable texts are taken from it; the rest follows the default locale.
          mapFields(e.fields, value, `.locales.${locale}`, checking(e.at))
          other[locale] = value
        }
      }
    }

    const fields = e.fields
    const source = data
    documents.push({
      type: e.type,
      slug: e.slug,
      key: typeof key === 'string' ? key : undefined,
      status: status === 'draft' ? 'draft' : 'published',
      locales: other,
      resolve: (resolver) =>
        mapFields(fields, source, '', {
          onUnknown: () => undefined,
          onMedia: (_path, src) => resolver.media(String(src)),
          onRelation: (_path, to, k) => resolver.relation(to, String(k)),
        }),
      rank:
        e.slug === null ? order.indexOf(e.type) : e.type === PAGES_SCREEN ? Infinity : order.length,
    })
  }
  await Promise.all(checks)
  if (issues.length) throw new SeedError(issues)

  // Stable sort: items keep their order within a file.
  documents.sort((a, b) => a.rank - b.rank)
  return {
    documents: documents.map(({ rank: _, ...d }) => d),
    media: [...media.values()],
  }
}
