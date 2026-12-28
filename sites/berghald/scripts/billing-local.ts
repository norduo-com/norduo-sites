/*
 * The local billing database behind Áskrift: migrates it and fills it with one of billing's
 * made-up states, in the same local store the site's dev server uses. Local only; there is
 * no way to point it at a real database.
 *
 *   pnpm --filter berghald billing:seed [active|noCard|failed1|failed3|locked|ended]
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { isSeedState, SEED_STATES, seedSql, type SeedState } from '@norduo/billing/seed'

import cms from '../cms.config'

const site = join(import.meta.dirname, '..')
const config = join(site, '../../apps/billing/wrangler.jsonc')

function wrangler(persistTo: string, ...args: string[]) {
  execFileSync(
    join(site, 'node_modules/.bin/wrangler'),
    ['d1', ...args, '--config', config, '--local', '--persist-to', resolve(site, persistTo)],
    { cwd: site, stdio: 'pipe' },
  )
}

/** Applies billing's migrations to the local D1 under `persistTo` (relative to the site). */
function migrateBilling(persistTo: string) {
  wrangler(persistTo, 'migrations', 'apply', 'norduo-billing')
}

/** Runs SQL on that database. */
export function billingSql(persistTo: string, sql: string) {
  const dir = mkdtempSync(join(tmpdir(), 'billing-seed-'))
  const file = join(dir, 'seed.sql')
  try {
    writeFileSync(file, sql)
    wrangler(persistTo, 'execute', 'norduo-billing', '--file', file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Replaces everything in that database with `state`, dated around today. */
export function seedBilling(persistTo: string, state: SeedState) {
  billingSql(persistTo, seedSql(state, cms.site.id, new Date().toISOString().slice(0, 10)))
}

// The resolved path, or a checkout reached through a symlink would seed nothing and say nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const state = process.argv[2] ?? 'active'
  if (!isSeedState(state)) {
    console.error(`Unknown state "${state}". One of: ${SEED_STATES.join(', ')}`)
    process.exit(1)
  }
  // Where `pnpm dev` keeps its local data, unless an e2e server's own store is named.
  const persistTo = process.argv[3] ?? '.wrangler/state'
  migrateBilling(persistTo)
  seedBilling(persistTo, state)
  console.log(`Local billing seeded: ${state}`)
}
