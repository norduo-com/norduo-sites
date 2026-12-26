import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

import { sqlStatements } from '../test/d1'

const cmsDir = join(import.meta.dirname, '../..')
const drizzleKit = join(cmsDir, 'node_modules/.bin/drizzle-kit')

/**
 * The SQL `db:generate` may still want to write: the drop or rename half of a change whose
 * migration comes in a later PR (docs/architecture.md §2). Empty unless one is under way.
 */
const PENDING_CONTRACT: string[] = ['ALTER TABLE `documents` DROP COLUMN `needs_review`;']

/** Runs drizzle-kit in the package, with no stdin so a rename prompt fails instead of hanging. */
function kit(...args: string[]) {
  return execFileSync(drizzleKit, args, {
    cwd: cmsDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  })
}

describe('migrations', () => {
  it('have consistent snapshots (drizzle-kit check)', () => {
    expect(kit('check')).toContain("Everything's fine")
  })

  // `drizzle-kit check` only compares the snapshots with each other, not with schema.ts. A
  // schema edit with no `pnpm --filter @norduo/cms db:generate` shows up here: generate would
  // write a new migration. It runs on a copy, so the real migrations are never touched.
  it('match src/db/schema.ts, apart from the pending contract statements', async () => {
    const copy = await mkdtemp(join(tmpdir(), 'cms-migrations-'))
    try {
      await cp(join(cmsDir, 'migrations'), copy, { recursive: true })
      const before = await readdir(copy)
      // drizzle-kit joins `--out` onto "./", so it has to be relative to the package.
      const out = kit(
        'generate',
        '--dialect',
        'sqlite',
        '--schema',
        './src/db/schema.ts',
        '--out',
        relative(cmsDir, copy),
      )
      const added = (await readdir(copy)).filter((file) => !before.includes(file))
      const pending: string[] = []
      for (const file of added)
        pending.push(...sqlStatements(await readFile(join(copy, file), 'utf8')))
      expect(
        pending,
        'schema.ts changed without a migration (`pnpm --filter @norduo/cms db:generate`), or PENDING_CONTRACT is out of date: see docs/architecture.md §2',
      ).toEqual(PENDING_CONTRACT)
      // A possible rename makes generate stop and ask, writing nothing: check it got to the end.
      expect(out).toContain(added.length ? 'Your SQL migration file' : 'No schema changes')
    } finally {
      await rm(copy, { recursive: true, force: true })
    }
  })
})
