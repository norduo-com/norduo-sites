// @vitest-environment node
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { COPIES_PER_NIGHT, copyMedia } from './media-copy'

let mf: Miniflare
let env: { DB: D1Database; MEDIA: R2Bucket; MEDIA_COPY: R2Bucket }

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-11-01',
      d1Databases: ['DB'],
      r2Buckets: ['MEDIA', 'MEDIA_COPY'],
    }),
  )
  env = (await mf.getBindings()) as unknown as typeof env
  await env.DB.prepare('create table media (key text not null, created_at integer not null)').run()
})
afterAll(() => mf.dispose())

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  await env.DB.prepare('delete from media').run()
  for (const bucket of [env.MEDIA, env.MEDIA_COPY]) {
    const { objects } = await bucket.list()
    if (objects.length) await bucket.delete(objects.map((o) => o.key))
  }
})
afterEach(() => vi.restoreAllMocks())

const row = (key: string, createdAt = 0) =>
  env.DB.prepare('insert into media (key, created_at) values (?, ?)').bind(key, createdAt).run()

const file = (key: string, body = key) =>
  env.MEDIA.put(key, body, { httpMetadata: { contentType: 'video/mp4' } })

const copies = async () => (await env.MEDIA_COPY.list()).objects.map((o) => o.key)

describe('copyMedia', () => {
  it('copies the files of the media library, with their content type', async () => {
    await file('media/a.mp4', 'the video')
    await row('media/a.mp4')
    const reportError = vi.fn()

    await copyMedia(env, reportError)

    const copy = await env.MEDIA_COPY.get('media/a.mp4')
    expect(await copy?.text()).toBe('the video')
    expect(copy?.httpMetadata?.contentType).toBe('video/mp4')
    expect(reportError).not.toHaveBeenCalled()
  })

  it('never copies enquiry photos, other folders or a file without a row', async () => {
    for (const key of ['enquiries/1/0.full', 'tmp/raw', 'share/a.jpg', 'media/abandoned.mp4'])
      await file(key)
    // Even a row can't bring in a file from outside `media/`.
    await row('enquiries/1/0.full')

    await copyMedia(env, vi.fn())

    expect(await copies()).toEqual([])
  })

  it('copies the newest first, a batch a night, and each file only once', async () => {
    for (let n = 0; n <= COPIES_PER_NIGHT; n++) {
      const key = `media/${String(n).padStart(2, '0')}.mp4`
      await file(key)
      await row(key, n)
    }

    await copyMedia(env, vi.fn())
    expect(await copies()).toHaveLength(COPIES_PER_NIGHT)
    expect(await copies()).not.toContain('media/00.mp4')
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: COPIES_PER_NIGHT,
      failed: 0,
      waiting: 1,
    })

    await copyMedia(env, vi.fn())
    expect(await copies()).toHaveLength(COPIES_PER_NIGHT + 1)
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: 1,
      failed: 0,
      waiting: 0,
    })
  })

  it('copies the other files when one fails, reports it once and rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // The newest file fails, so the other one comes after the failure.
    await file('media/bad.mp4')
    await row('media/bad.mp4', 2)
    await file('media/a.mp4')
    await row('media/a.mp4', 1)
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
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (let n = 1; n <= COPIES_PER_NIGHT; n++) await row(`media/gone-${String(n)}.mp4`, n)
    await file('media/older.mp4')
    await row('media/older.mp4', 0)

    await expect(copyMedia(env, vi.fn())).rejects.toThrow('Media copy failed')

    expect(await copies()).toEqual(['media/older.mp4'])
    expect(console.log).toHaveBeenLastCalledWith('mediaCopy', {
      copied: 1,
      failed: COPIES_PER_NIGHT,
      waiting: 0,
    })
  })
})
