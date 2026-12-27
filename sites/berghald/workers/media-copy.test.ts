// @vitest-environment node
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { COPIES_PER_NIGHT, copyMedia } from './media-copy'

/**
 * A test that times out keeps running, so each takes a database and buckets of its own to keep
 * its writes away from the next one.
 */
const SETS = 5
const sets = (name: string) => Array.from({ length: SETS }, (_, n) => `${name}_${String(n)}`)

let mf: Miniflare
let bindings: Record<string, unknown>
let taken = 0

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-11-01',
      d1Databases: sets('DB'),
      r2Buckets: [...sets('MEDIA'), ...sets('MEDIA_COPY')],
    }),
  )
  bindings = await mf.getBindings()
  // Starting Miniflare's own process can pass the hook's 10 seconds on a busy machine.
}, 60_000)
afterAll(() => mf.dispose())

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

async function library() {
  if (taken >= SETS) throw new Error('No bindings left for this test: raise SETS')
  const n = String(taken++)
  const env = {
    DB: bindings[`DB_${n}`] as D1Database,
    MEDIA: bindings[`MEDIA_${n}`] as R2Bucket,
    MEDIA_COPY: bindings[`MEDIA_COPY_${n}`] as R2Bucket,
  }
  await env.DB.prepare('create table media (key text not null, created_at integer not null)').run()
  const insert = env.DB.prepare('insert into media (key, created_at) values (?, ?)')
  return {
    env,
    /** Oldest first. */
    rows: (...keys: string[]) => env.DB.batch(keys.map((key, at) => insert.bind(key, at))),
    file: (key: string, body = key) =>
      env.MEDIA.put(key, body, { httpMetadata: { contentType: 'video/mp4' } }),
    copies: async () => (await env.MEDIA_COPY.list()).objects.map((o) => o.key),
  }
}

/**
 * Buckets in memory, for a test with more files than a night's batch: round trips to Miniflare
 * for each file made it slow. `copied` holds every put, in order.
 */
function memoryBuckets(keys: string[]) {
  const copied: string[] = []
  const listing = (stored: string[]) =>
    Promise.resolve({ objects: stored.map((key) => ({ key })), truncated: false })
  return {
    copied,
    MEDIA: {
      list: () => listing(keys),
      get: (key: string) => Promise.resolve(keys.includes(key) ? { body: key } : null),
    } as unknown as R2Bucket,
    MEDIA_COPY: {
      list: () => listing(copied),
      put: (key: string) => Promise.resolve(copied.push(key)),
    } as unknown as R2Bucket,
  }
}

// The first call into Miniflare's process has taken over 4 s on a busy machine.
describe('copyMedia', { timeout: 20_000 }, () => {
  it('copies the files of the media library, with their content type', async () => {
    const { env, rows, file } = await library()
    await file('media/a.mp4', 'the video')
    await rows('media/a.mp4')
    const reportError = vi.fn()

    await copyMedia(env, reportError)

    const copy = await env.MEDIA_COPY.get('media/a.mp4')
    expect(await copy?.text()).toBe('the video')
    expect(copy?.httpMetadata?.contentType).toBe('video/mp4')
    expect(reportError).not.toHaveBeenCalled()
  })

  it('never copies enquiry photos, other folders or a file without a row', async () => {
    const { env, rows, file, copies } = await library()
    for (const key of ['enquiries/1/0.full', 'tmp/raw', 'share/a.jpg', 'media/abandoned.mp4'])
      await file(key)
    // Even a row can't bring in a file from outside `media/`.
    await rows('enquiries/1/0.full')

    await copyMedia(env, vi.fn())

    expect(await copies()).toEqual([])
  })

  it('copies the newest first, a batch a night, and each file only once', async () => {
    const { env, rows } = await library()
    const keys = Array.from(
      { length: COPIES_PER_NIGHT + 1 },
      (_, n) => `media/${String(n).padStart(2, '0')}.mp4`,
    )
    await rows(...keys)
    const buckets = memoryBuckets(keys)
    const [oldest, ...newer] = keys
    const newestFirst = newer.reverse()

    await copyMedia({ ...env, ...buckets }, vi.fn())
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: COPIES_PER_NIGHT,
      failed: 0,
      waiting: 1,
    })
    expect(buckets.copied).toEqual(newestFirst)

    await copyMedia({ ...env, ...buckets }, vi.fn())
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: 1,
      failed: 0,
      waiting: 0,
    })
    expect(buckets.copied).toEqual([...newestFirst, oldest])
  })

  it('copies the other files when one fails, reports it once and rejects', async () => {
    const { env, rows, file, copies } = await library()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await file('media/bad.mp4')
    await file('media/a.mp4')
    // The newest file fails, so the other one comes after the failure.
    await rows('media/a.mp4', 'media/bad.mp4')
    const bucket = env.MEDIA_COPY
    const failing = {
      list: (options: R2ListOptions) => bucket.list(options),
      put: (key: string, body: ReadableStream, options: R2PutOptions) =>
        key === 'media/bad.mp4'
          ? Promise.reject(new Error('R2 down'))
          : bucket.put(key, body, options),
    } as unknown as R2Bucket
    const reportError = vi.fn()

    await expect(copyMedia({ ...env, MEDIA_COPY: failing }, reportError)).rejects.toThrow(
      'Media copy failed',
    )

    expect(await copies()).toEqual(['media/a.mp4'])
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: 'Media copy failed' }),
    )
  })

  it("reports files that are gone without letting them fill the night's batch", async () => {
    const { env, rows, file, copies } = await library()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const gone = Array.from({ length: COPIES_PER_NIGHT }, (_, n) => `media/gone-${String(n)}.mp4`)
    await rows('media/older.mp4', ...gone)
    await file('media/older.mp4')

    await expect(copyMedia(env, vi.fn())).rejects.toThrow('Media copy failed')

    expect(await copies()).toEqual(['media/older.mp4'])
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: 1,
      failed: COPIES_PER_NIGHT,
      waiting: 0,
    })
  })
})
