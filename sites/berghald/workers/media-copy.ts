/**
 * The nightly second copy of photos and videos, in a bucket of its own with no lifecycle rule.
 * It only adds: a photo deleted in Vefstjórn stays in the copy (docs/ops.md, Photos and videos).
 *
 * Only files with a `media` row are copied. That leaves out enquiry photos (customers' personal
 * data, under `enquiries/`) and abandoned uploads.
 */

/**
 * A run on Workers Free gets 10 ms CPU, 1,000 R2 calls and 50 D1 queries, shared with the rest
 * of the cron. A copy takes two R2 calls; files over this wait for the next night.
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
  // Newest first, so a new upload doesn't wait behind a backlog. The rows are read before the
  // bucket is listed: a row is only added once its file is stored.
  const { results } = await DB.prepare(
    "select key from media where key like 'media/%' order by created_at desc",
  ).all<{ key: string }>()
  const stored = await mediaKeys(MEDIA)
  const copies = await mediaKeys(MEDIA_COPY)
  const uncopied = results.map((r) => r.key).filter((key) => !copies.has(key))
  // A row whose file is gone is a failure, but takes no place in tonight's batch.
  const failed = uncopied
    .filter((key) => !stored.has(key))
    .map((key) => new Error(`${key} is not in the media bucket`))
  const copyable = uncopied.filter((key) => stored.has(key))
  const tonight = copyable.slice(0, COPIES_PER_NIGHT)

  let copied = 0
  // One at a time, and streamed: a video is too big to hold in memory.
  for (const key of tonight) {
    try {
      const file = await MEDIA.get(key)
      if (!file) throw new Error('No such file in the media bucket')
      await MEDIA_COPY.put(key, file.body, { httpMetadata: file.httpMetadata })
      copied++
    } catch (cause) {
      failed.push(new Error(`${key} not copied`, { cause }))
    }
  }
  console.log('mediaCopy', {
    copied,
    failed: failed.length,
    waiting: copyable.length - tonight.length,
  })
  if (failed.length > 0) {
    // A few are enough to start from, and a lost bucket would otherwise log every file.
    for (const error of failed.slice(0, 10)) console.error(error)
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
