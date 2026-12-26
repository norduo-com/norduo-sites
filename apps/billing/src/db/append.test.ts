import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

/*
 * Who may write what to the append-only tables: `append.ts` inserts, nothing updates or
 * deletes. `seed.ts` empties a local database and tests set one up, so both are left out.
 */
const WRITE =
  /(\.(insert|update|delete)\(\s*|(insert\s+(or\s+\w+\s+)?into|update|delete\s+from)\s+)/
const APPEND_ONLY = /(invoices|consents|auditLog|audit_log)\b/
const forbidden = new RegExp(WRITE.source + APPEND_ONLY.source, 'i')

describe('invoices, consents and audit_log', () => {
  it('are written nowhere but append.ts', async () => {
    const files = (await readdir(SRC, { recursive: true }))
      .map((f) => join(SRC, f))
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .filter((f) => !['db/append.ts', 'seed.ts'].includes(relative(SRC, f)))
    expect(files.length).toBeGreaterThan(5)
    for (const file of files) {
      expect(await readFile(file, 'utf8'), relative(SRC, file)).not.toMatch(forbidden)
    }
  })

  it('append.ts only inserts', async () => {
    const source = await readFile(join(import.meta.dirname, 'append.ts'), 'utf8')
    expect(source).not.toMatch(/\.(update|delete)\(|onConflict/)
  })

  it('would catch an update or a delete', () => {
    for (const write of [
      'db.update(invoices)',
      'db.delete(consents)',
      'db.insert(auditLog)',
      'sql`UPDATE invoices set amount_ore = 0`',
      'delete from audit_log',
    ]) {
      expect(write).toMatch(forbidden)
    }
    expect('db.update(invoiceCounter)').not.toMatch(forbidden)
  })
})
