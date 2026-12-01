import { join } from 'node:path'

import { runSeed } from '@norduo/cms/seed'
import type { FullConfig } from '@playwright/test'

import cms from '../cms.config'

/**
 * Runs after the web server is up: wipes its content and loads the committed fixtures, so
 * every run (and CI) starts from the same content. Tests still name what they create
 * uniquely, since a reused local server keeps what earlier tests wrote until the next run.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL
  if (!baseURL) throw new Error('No baseURL to seed')
  await runSeed({
    config: cms,
    source: join(import.meta.dirname, '../seed/fixtures'),
    api: `${baseURL}/api/cms`,
    target: 'local',
    log: () => undefined,
  })
}
