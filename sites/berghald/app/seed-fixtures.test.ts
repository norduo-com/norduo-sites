// @vitest-environment node
import { join } from 'node:path'

import { loadSeed } from '@norduo/cms/seed'
import { expect, it } from 'vitest'

import cms from '../cms.config'

// e2e seeds these before every run, so a field added, renamed or required in cms.config.ts
// that the fixtures don't follow fails `pnpm check` here, not halfway through e2e.
it('the committed seed fixtures fit cms.config.ts', async () => {
  const seed = await loadSeed(cms, join(import.meta.dirname, '../seed/fixtures'))
  expect(seed.documents.length).toBeGreaterThan(0)
})
