/**
 * The nightly second copy of photos and videos, in a bucket of its own with no lifecycle rule.
 * It only adds: a photo deleted in Vefstjórn stays in the copy (docs/ops.md, Photos and videos).
 *
 * Only files with a `media` row are copied. That leaves out enquiry photos (customers' personal
 * data, under `enquiries/`) and abandoned uploads.
 */

/**
 * A run on Workers Free gets 10 ms CPU and 1,000 R2 and D1 calls, shared with the rest of the
 * cron. A copy takes two calls; files over this wait for the next night.
 */
export const COPIES_PER_NIGHT = 20

type CopyEnv = Pick<Env, 'DB' | 'MEDIA' | 'MEDIA_COPY'>

/** A file that fails doesn't stop the others; failures are reported once, then the run rejects. */
export async function copyMedia(env: CopyEnv, reportError: (error: Error) => void): Promise<void> {
  try {
    await copyMissing(env)
  } catch (cause) {
    const error = new Error('Media copy failed', { cause })
    console.error(error)
    reportError(error)
    throw error
  }
}

async function copyMissing({ DB, MEDIA, MEDIA_COPY }: CopyEnv): Promise<void> {
  // Optional only because the preview Worker, which has no cron, has no such bucket.
  if (!MEDIA_COPY) throw new Error('No MEDIA_COPY binding')
  const copied = await mediaKeys(MEDIA_COPY)
  // Newest first, so a new upload doesn't wait behind a backlog.
  const { results } = await DB.prepare(
    "select key from media where key like 'media/%' order by created_at desc",
  ).all<{ key: string }>()
  const missing = results.map((r) => r.key).filter((key) => !copied.has(key))
  const tonight = missing.slice(0, COPIES_PER_NIGHT)

  const failed: Error[] = []
  // One at a time, and streamed: a video is too big to hold in memory.
  for (const key of tonight) {
    try {
      const file = await MEDIA.get(key)
      if (!file) throw new Error('No such file in the media bucket')
      await MEDIA_COPY.put(key, file.body, { httpMetadata: file.httpMetadata })
    } catch (cause) {
      failed.push(new Error(`${key} not copied`, { cause }))
      console.error(failed.at(-1))
    }
  }
  console.log('mediaCopy', {
    copied: tonight.length - failed.length,
    waiting: missing.length - tonight.length,
  })
  if (failed.length > 0) {
    throw new AggregateError(failed, `${String(failed.length)} files not copied`)
  }
}

async function mediaKeys(bucket: R2Bucket): Promise<Set<string>> {
  const keys = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: 'media/', cursor })
    for (const { key } of page.objects) keys.add(key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return keys
}
