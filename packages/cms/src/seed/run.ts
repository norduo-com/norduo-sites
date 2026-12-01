import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

import sharp from 'sharp'

import { type CmsConfig, PAGES_SCREEN } from '../define'
import { VIDEO_TYPE } from '../gallery'
import { MASTER_MAX_EDGE } from '../media'
import { loadSeed, type SeedMedia } from './folder'

/*
 * The seed runner: loads a seed folder (`folder.ts`) into a site through its admin API, the
 * same one Vefstjórn uses, so validation, `media_refs`, blurred previews and translation are
 * the same as for content entered by hand. Photos are made into masters here the way
 * Vefstjórn's browser step does (≤ 2560 px, orientation applied, EXIF dropped).
 */

export interface SeedOptions {
  config: CmsConfig
  /** The seed folder. */
  source: string
  /** Where the site mounts the CMS API, e.g. "http://localhost:5173/api/cms". */
  api: string
  /**
   * `local` wipes the site's content first (development only) and can run again and again.
   * `prod` is one-off: it refuses if any document exists.
   */
  target: 'local' | 'prod'
  /** False leaves other locales' texts pending (the nightly retry translates them). */
  translate?: boolean
  /** Sent with every API call, e.g. a Cloudflare Access service token. */
  headers?: Record<string, string>
  fetch?: typeof fetch
  log?: (line: string) => void
}

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** The start of an error response: an HTML page (a wrong URL, Access) would fill the screen. */
const excerpt = async (res: Response) => (await res.text()).slice(0, 300)

/** A photo's master, as Vefstjórn's browser makes it: WebP q 0.9, ≤ 2560 px, no metadata. */
async function masterOf(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const out = await sharp(path)
    .rotate()
    .resize({
      width: MASTER_MAX_EDGE,
      height: MASTER_MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 90 })
    .toBuffer()
  return new Uint8Array(out)
}

export async function runSeed(options: SeedOptions): Promise<void> {
  const { config, target, translate = true } = options
  const doFetch = options.fetch ?? fetch
  const log = options.log ?? console.log
  const base = options.api.replace(/\/$/, '')

  const seed = await loadSeed(config, options.source)

  /** One admin API call; throws on anything but 2xx. The Images binding may 503 under load. */
  async function call<T>(method: string, path: string, body?: unknown, tries = 3): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const headers = new Headers(options.headers)
      let payload: BodyInit | undefined
      if (body instanceof FormData) payload = body
      else if (body !== undefined) {
        payload = JSON.stringify(body)
        headers.set('content-type', 'application/json')
      }
      const res = await doFetch(`${base}/admin${path}`, { method, headers, body: payload })
      if (res.ok) return await res.json()
      if (res.status === 503 && attempt < tries) {
        await wait(1000 * attempt)
        continue
      }
      throw new Error(`${method} ${path}: ${String(res.status)} ${await excerpt(res)}`)
    }
  }

  if (target === 'local') {
    await call('POST', '/reset').catch((err: unknown) => {
      throw new Error(
        `Couldn't wipe the local site (is it running, with ENVIRONMENT=development?): ${String(err)}`,
      )
    })
  } else {
    const types = [
      ...Object.keys(config.collections),
      ...Object.keys(config.singletons ?? {}),
      ...(Object.keys(config.pages ?? {}).length ? [PAGES_SCREEN] : []),
    ]
    for (const type of types) {
      const docs = await call<unknown[]>('GET', `/content/${type}`)
      if (docs.length > 0) {
        throw new Error(`The site already has content (${type}); a prod seed runs only once.`)
      }
    }
  }

  // ---------- media ----------

  async function uploadPhoto(m: SeedMedia) {
    const form = new FormData()
    form.set('file', new File([await masterOf(m.path)], basename(m.src), { type: 'image/webp' }))
    return (await call<{ id: string }>('POST', '/media', form)).id
  }

  async function uploadVideo(m: SeedMedia) {
    const bytes = new Uint8Array(await readFile(m.path))
    const ticket = await call<{ id: string; url: string; headers: Record<string, string> }>(
      'POST',
      '/media/video',
      { size: bytes.byteLength, type: VIDEO_TYPE },
    )
    // A presigned R2 URL gets only its own headers; the Worker's local stand-in ours too.
    const local = ticket.url.startsWith('/')
    const url = local ? new URL(ticket.url, base).href : ticket.url
    const headers = new Headers(local ? options.headers : undefined)
    for (const [name, value] of Object.entries(ticket.headers)) headers.set(name, value)
    const res = await doFetch(url, { method: 'PUT', headers, body: bytes })
    if (!res.ok) throw new Error(`PUT ${m.src}: ${String(res.status)} ${await excerpt(res)}`)
    await call('POST', `/media/video/${ticket.id}`, { filename: basename(m.src) })
    return ticket.id
  }

  const mediaIds = new Map<string, string>()
  for (const m of seed.media) {
    const id = m.kind === 'video' ? await uploadVideo(m) : await uploadPhoto(m)
    if (m.alt) await call('PATCH', `/media/${id}`, { alt: m.alt })
    mediaIds.set(m.src, id)
    log(`  ${m.src}`)
  }
  log(`${String(seed.media.length)} photo(s) and video(s) uploaded`)

  // ---------- documents ----------

  const slugs = new Map<string, string>()
  const lookup = <T>(map: Map<string, T>, key: string) => {
    const value = map.get(key)
    if (value === undefined) throw new Error(`Seed reference "${key}" was never written`)
    return value
  }
  const translateQuery = (skip: boolean) => (skip ? '?translate=0' : '')

  for (const doc of seed.documents) {
    const data = doc.resolve({
      media: (src) => lookup(mediaIds, src),
      relation: (to, key) => lookup(slugs, `${to}:${key}`),
    })
    // With English of its own, the default locale's save leaves translating to the English
    // save, so a machine translation can't land over the seeded English.
    const own = Object.keys(doc.locales).length > 0
    const defaultLocaleQuery = translateQuery(!translate || own)
    let slug = doc.slug
    if (slug === null) {
      slug = (
        await call<{ slug: string }>('POST', `/content/${doc.type}${defaultLocaleQuery}`, {
          status: doc.status,
          data,
        })
      ).slug
      if (doc.key !== undefined) slugs.set(`${doc.type}:${doc.key}`, slug)
    } else {
      await call('PUT', `/content/${doc.type}/${slug}${defaultLocaleQuery}`, { data })
    }
    for (const [locale, texts] of Object.entries(doc.locales)) {
      await call('PUT', `/content/${doc.type}/${slug}${translateQuery(!translate)}`, {
        locale,
        data: texts,
      })
    }
    log(`  ${doc.type}/${doc.slug ?? doc.key ?? slug}`)
  }
  log(`${String(seed.documents.length)} document(s) written`)
}
