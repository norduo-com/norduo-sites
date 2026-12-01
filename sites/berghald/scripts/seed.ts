// pnpm --filter berghald seed [--source <dir>] [--target local|prod] [--no-translate]
// Loads a seed folder into the site through Vefstjórn's admin API (packages/cms/src/seed).
import { join } from 'node:path'

import { seedCli } from '@norduo/cms/seed'

import cms from '../cms.config'

process.exitCode = await seedCli(cms, process.argv.slice(2), {
  api: {
    local: 'http://localhost:5173/api/cms',
    prod: 'https://berghald.eythorkonrads.com/api/cms',
  },
  fixtures: join(import.meta.dirname, '../seed/fixtures'),
})
