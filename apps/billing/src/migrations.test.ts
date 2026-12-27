import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { unstable_readConfig } from 'wrangler'

import { APPROVALS, destructiveStatements, unapprovedMigrations } from './test/destructive'

const billing = join(import.meta.dirname, '..')

describe("billing's migrations", () => {
  it('drop or delete nothing the owner has not approved', async () => {
    expect(
      await unapprovedMigrations(billing),
      'Only the owner approves this: docs/ops.md, Billing, Destructive migrations',
    ).toEqual([])
  })

  it('are looked for where wrangler applies them from', () => {
    const config = unstable_readConfig({ config: join(billing, 'wrangler.jsonc') })
    expect(config.d1_databases.map((db) => db.migrations_dir)).toEqual(['./migrations'])
  })
})

const words = (sql: string) => destructiveStatements(sql).map((found) => found.word)

describe('destructiveStatements', () => {
  it.each([
    ['DROP TABLE', 'DROP TABLE `credits`;', ['DROP']],
    ['DELETE', 'DELETE FROM `credits` WHERE id = 1;', ['DELETE']],
    ['lower case', 'drop table credits;\ndelete from discounts;', ['DROP', 'DELETE']],
    ['mixed case', 'Alter Table clients Drop Column kennitala;', ['DROP']],
    ['a statement over several lines', 'ALTER TABLE `clients`\n\tDROP\n\tCOLUMN `x`;', ['DROP']],
    ['a comment inside a statement', 'DELETE\n-- every row\nFROM credits;', ['DELETE']],
    ['a block comment as the only space', 'drop/* for good */table credits;', ['DROP']],
    ['a statement after a comment', '-- tidy up\nDROP INDEX `credits_client`;', ['DROP']],
    ["a quote in a comment (the client's)", "-- client's\nDELETE FROM credits; -- '", ['DELETE']],
    ['a comment marker in a string', "UPDATE t SET a = '--'; DELETE FROM t;", ['DELETE']],
    ['a comment marker in a name', 'SELECT `/*`; DROP TABLE t; -- */', ['DROP']],
    ['a string that is never closed', "SELECT 'oops;\nDROP TABLE t;", ['DROP']],
    [
      "drizzle's table rebuild",
      'CREATE TABLE `__new_t` (`a` text);--> statement-breakpoint\nDROP TABLE `t`;--> statement-breakpoint\nALTER TABLE `__new_t` RENAME TO `t`;',
      ['DROP'],
    ],
    ['a cascading foreign key', 'FOREIGN KEY (a) REFERENCES t(id) ON DELETE cascade', ['DELETE']],
    ['a clearing foreign key', 'a integer REFERENCES t(id) ON DELETE SET NULL', ['DELETE']],
  ])('finds %s', (_name, sql, found) => {
    expect(words(sql)).toEqual(found)
  })

  it.each([
    ['additions', 'CREATE TABLE t (a text);\nALTER TABLE t ADD b integer;'],
    ['a line comment', '-- DROP TABLE clients;\nSELECT 1;'],
    ['a block comment over lines', '/*\nDELETE FROM clients;\ndrop table t;\n*/\nSELECT 1;'],
    ['a block comment that is never closed', 'SELECT 1; /* DROP TABLE t;'],
    [
      'names that only contain the words',
      'ALTER TABLE t ADD deleted_at text;\n-- x\nSELECT drops;',
    ],
    ['the words in a string', "INSERT INTO t VALUES ('delete', 'it''s a drop');"],
    ['the words as quoted names', 'CREATE TABLE "drop" (`delete` text, [drop] text);'],
    [
      "drizzle's foreign keys",
      'FOREIGN KEY (`a`) REFERENCES `t`(`id`) ON UPDATE no action ON DELETE no action',
    ],
    ['a restricting foreign key', 'a integer REFERENCES t(id) on\n  delete\n  restrict'],
  ])('passes %s', (_name, sql) => {
    expect(words(sql)).toEqual([])
  })

  it('counts lines past comments and strings that span several', () => {
    const sql = "/*\n\n*/\nSELECT 'a\nb';\nDROP TABLE t;"
    expect(destructiveStatements(sql)).toEqual([{ line: 6, word: 'DROP' }])
  })
})

describe('unapprovedMigrations', () => {
  const sql = 'DROP TABLE `credits`;\n'
  const hash = createHash('sha256').update(sql).digest('hex')
  const approval = `${hash}  migrations/0001_drop.sql`
  let root: string

  async function write(name: string, text: string) {
    await mkdir(dirname(join(root, name)), { recursive: true })
    await writeFile(join(root, name), text)
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'billing-migrations-'))
    await write('migrations/0000_init.sql', 'CREATE TABLE `credits` (`id` integer);\n')
    await write('migrations/meta/_journal.json', '{ "drop": "delete" }')
  })

  afterEach(() => rm(root, { recursive: true, force: true }))

  it('passes migrations that only add, with or without an approvals file', async () => {
    expect(await unapprovedMigrations(root)).toEqual([])
  })

  it('names the file, the line and the line that would approve it', async () => {
    await write('migrations/0001_drop.sql', sql)
    expect(await unapprovedMigrations(root)).toEqual([
      `migrations/0001_drop.sql (DROP on line 1). Only the owner approves it, by adding this line to ${APPROVALS}: ${approval}`,
    ])
  })

  it('passes a file approved by name and content', async () => {
    await write('migrations/0001_drop.sql', sql)
    await write(APPROVALS, `# why it is safe\n\n${approval}\n`)
    expect(await unapprovedMigrations(root)).toEqual([])
  })

  it('wants a new approval when an approved file changes', async () => {
    await write('migrations/0001_drop.sql', `${sql}DELETE FROM \`discounts\`;\n`)
    await write(APPROVALS, `${approval}\n`)
    expect(await unapprovedMigrations(root)).toHaveLength(1)
  })

  it('does not carry an approval over to another file, or take one that is commented out', async () => {
    await write('migrations/0001_drop.sql', sql)
    await write('migrations/0002_drop.sql', sql)
    await write(APPROVALS, `${approval}\n# ${hash}  migrations/0002_drop.sql\n`)
    const problems = await unapprovedMigrations(root)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^migrations\/0002_drop\.sql /)
  })

  it('looks in folders below migrations', async () => {
    await write('migrations/0001_nested/migration.SQL', sql)
    expect(await unapprovedMigrations(root)).toHaveLength(1)
  })
})
