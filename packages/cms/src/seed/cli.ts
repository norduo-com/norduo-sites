import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import type { CmsConfig } from '../define'
import { runSeed } from './run'

export interface SeedCliSite {
  /** The CMS API of each target, e.g. "http://localhost:5173/api/cms". */
  api: { local: string; prod: string }
  /** The folder seeded when no `--source` is given (the site's committed fixtures). */
  fixtures: string
}

const USAGE = `Usage: seed [--source <dir>] [--target local|prod] [--no-translate]

  --source <dir>    seed folder (default: the site's fixtures)
  --target local    wipe the local site (pnpm dev) and load the folder (default)
  --target prod     load an empty live site once; needs CF_ACCESS_CLIENT_ID and
                    CF_ACCESS_CLIENT_SECRET (an Access service token)
  --no-translate    leave English pending instead of machine translating it
  SEED_API=<url>    overrides the target's CMS API URL`

/** `pnpm seed` for a site: parses the arguments and runs `runSeed`. Returns the exit code. */
export async function seedCli(config: CmsConfig, argv: string[], site: SeedCliSite) {
  let args
  try {
    args = parseArgs({
      args: argv,
      options: {
        source: { type: 'string' },
        target: { type: 'string', default: 'local' },
        translate: { type: 'boolean', default: true },
        help: { type: 'boolean', short: 'h' },
      },
      allowNegative: true,
    }).values
  } catch (err) {
    console.error(`${err instanceof Error ? err.message : String(err)}\n\n${USAGE}`)
    return 2
  }
  if (args.help) {
    console.log(USAGE)
    return 0
  }
  const target = args.target
  if (target !== 'local' && target !== 'prod') {
    console.error(`--target must be local or prod\n\n${USAGE}`)
    return 2
  }

  const headers: Record<string, string> = {}
  const { CF_ACCESS_CLIENT_ID: id, CF_ACCESS_CLIENT_SECRET: secret, SEED_API } = process.env
  if (id && secret) {
    headers['cf-access-client-id'] = id
    headers['cf-access-client-secret'] = secret
  } else if (target === 'prod') {
    console.error('A prod seed needs CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET.')
    return 2
  }

  const source = resolve(args.source ?? site.fixtures)
  const api = SEED_API ?? site.api[target]
  console.log(`Seeding ${api} (${target}) from ${source}`)
  try {
    await runSeed({ config, source, api, target, translate: args.translate, headers })
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    return 1
  }
  console.log('Done.')
  return 0
}
