/**
 * Nightly backup: one JSON object per CMS table, under <YYYY-MM-DD>/ in the backup bucket,
 * which is separate from the media bucket. D1 Time Travel already gives 30 days of
 * point-in-time restore; this is the longer copy. The bucket's lifecycle rule deletes copies
 * after 90 days (docs/ops.md, Backups).
 *
 * `enquiries` is left out: it holds customers' personal data, which is kept only as long as
 * its own retention allows (#45), and Time Travel covers it for 30 days.
 */
// media_refs before media, which it points at: a photo added while the backup runs can't then
// leave a reference without its photo. A restore inserts in the reverse order.
export const BACKUP_TABLES = ['media_refs', 'media', 'documents', 'site_meta'] as const

/** A table that fails is reported and the others are still written; then the run rejects. */
export async function backupToR2(
  env: Pick<Env, 'DB' | 'BACKUPS'>,
  reportError: (error: Error) => void,
  now = new Date(),
): Promise<void> {
  const day = now.toISOString().slice(0, 10)
  const failed: string[] = []
  // A table at a time, so only one is in memory.
  for (const table of BACKUP_TABLES) {
    try {
      const { results } = await env.DB.prepare(`select * from ${table}`).all()
      await env.BACKUPS.put(`${day}/${table}.json`, JSON.stringify(results), {
        httpMetadata: { contentType: 'application/json' },
      })
    } catch (cause) {
      failed.push(table)
      const error = new Error(`Backup of ${table} failed`, { cause })
      console.error(error)
      reportError(error)
    }
  }
  if (failed.length > 0) throw new Error(`Backup incomplete: ${failed.join(', ')}`)
}
