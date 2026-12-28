import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { convertV4MiniflareOptions, Miniflare } from 'miniflare'

const MIGRATIONS = join(import.meta.dirname, '../../migrations')

/**
 * A real local D1 (via Miniflare) with billing's migrations applied, and an empty R2 bucket.
 * Tests only.
 */
export async function testDatabase() {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-11-01',
      d1Databases: ['DB'],
      r2Buckets: ['INVOICES'],
    }),
  )
  // Miniflare's proxy behaves like the Workers binding but isn't constructed by it.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const d1: D1Database = await mf.getD1Database('DB')
  const bucket = (await mf.getR2Bucket('INVOICES')) as unknown as R2Bucket

  /** Runs SQL one statement per line, or per drizzle breakpoint in a migration. */
  const run = async (statements: string[]) => {
    for (const statement of statements.map((s) => s.trim()).filter(Boolean)) {
      await d1.prepare(statement).run()
    }
  }

  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = await readFile(join(MIGRATIONS, file), 'utf8')
    await run(sql.split('--> statement-breakpoint'))
  }

  return { d1, bucket, run, dispose: () => mf.dispose() }
}
