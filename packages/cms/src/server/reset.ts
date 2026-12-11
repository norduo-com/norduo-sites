import { documents, media, mediaRefs } from '../db/schema'
import { bumpContentVersion } from './content-version'
import type { Db } from './types'

/** R2 prefixes that hold content; `backups/` is left alone. */
const CONTENT_PREFIXES = ['media/', 'tmp/']

/**
 * Deletes every document, photo and video, for a local seed to start over. Enquiries and
 * backups are kept. The route only exists in development (`index.ts`).
 */
export async function resetContent(db: Db, bucket: R2Bucket) {
  await db.batch([
    db.delete(mediaRefs),
    db.delete(documents),
    db.delete(media),
    bumpContentVersion(db),
  ])
  for (const prefix of CONTENT_PREFIXES) {
    let cursor: string | undefined
    do {
      const page = await bucket.list({ prefix, ...(cursor ? { cursor } : {}) })
      if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key))
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
  }
}
