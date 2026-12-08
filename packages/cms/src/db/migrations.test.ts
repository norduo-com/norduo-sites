import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const cmsDir = join(import.meta.dirname, '../..')
const drizzleKit = join(cmsDir, 'node_modules/.bin/drizzle-kit')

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
  it('match src/db/schema.ts, so `db:generate` has nothing to add', async () => {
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
      expect(
        await readdir(copy),
        'schema.ts changed without a migration: run `pnpm --filter @norduo/cms db:generate`',
      ).toEqual(before)
      expect(out).toContain('No schema changes')
    } finally {
      await rm(copy, { recursive: true, force: true })
    }
  })
})
