import { join } from 'node:path'

import { runSeed } from '@norduo/cms/seed'
import type { FullConfig } from '@playwright/test'

import cms from '../cms.config'

/**
 * The origin Node can reach the web server on. Browsers try IPv6 and IPv4 for "localhost",
 * but Node's fetch may try only one, and on CI the server listens on the other.
 */
async function reachable(baseURL: string) {
  const url = new URL(baseURL)
  const hosts = url.hostname === 'localhost' ? ['localhost', '127.0.0.1', '[::1]'] : [url.hostname]
  for (const host of hosts) {
    const origin = `${url.protocol}//${host}:${url.port}`
    const ok = await fetch(`${origin}/api/cms/health`).then(
      (res) => res.ok,
      () => false,
    )
    if (ok) return origin
  }
  throw new Error(`The web server at ${baseURL} doesn't answer`)
}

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
    api: `${await reachable(baseURL)}/api/cms`,
    target: 'local',
    log: () => undefined,
  })
}
