/**
 * Prints SQL that replaces the backed-up tables of a D1 with one night's backup.
 * Steps: docs/ops.md, "Restore drill".
 *
 *   npx tsx scripts/restore-sql.ts <folder with the .json files> > restore.sql
 */
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BACKUP_TABLES } from '../workers/backup'

type Row = Record<string, string | number | null>
export type Backup = Record<(typeof BACKUP_TABLES)[number], Row[]>

function literal(value: string | number | null): string {
  if (value === null) return 'NULL'
  if (typeof value === 'number') return String(value)
  return `'${value.replaceAll("'", "''")}'`
}

function insert(table: string, row: Row): string {
  const verb = table === 'media' ? 'INSERT OR REPLACE' : 'INSERT'
  const columns = Object.keys(row)
    .map((c) => `"${c}"`)
    .join(', ')
  return `${verb} INTO ${table} (${columns}) VALUES (${Object.values(row).map(literal).join(', ')});`
}

export function restoreSql(backup: Backup): string {
  return [
    // `media` rows are never deleted: the nightly sweep deletes every file that has no row,
    // so dropping the row of a photo uploaded since the backup would lose the photo for good.
    ...BACKUP_TABLES.filter((table) => table !== 'media').map((table) => `DELETE FROM ${table};`),
    ...[...BACKUP_TABLES]
      .reverse()
      .flatMap((table) => backup[table].map((row) => insert(table, row))),
    // The page cache is keyed on content_version: a restored, older number would bring back
    // pages cached under it, so move past every number used before.
    `INSERT INTO site_meta (key, value) VALUES ('content_version', unixepoch())
  ON CONFLICT (key) DO UPDATE SET value = max(value + 1, excluded.value);`,
    '',
  ].join('\n')
}

// Real paths: through a symlink the two differ, and the script would print nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2]
  if (!folder) throw new Error('Usage: tsx scripts/restore-sql.ts <folder>')
  const read = (table: string) =>
    JSON.parse(readFileSync(join(folder, `${table}.json`), 'utf8')) as Row[]
  process.stdout.write(
    restoreSql(Object.fromEntries(BACKUP_TABLES.map((t) => [t, read(t)])) as Backup),
  )
}
