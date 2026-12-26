import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'
import { unstable_readConfig } from 'wrangler'

const root = join(import.meta.dirname, '..')

describe('the super admin is not deployed yet', () => {
  it('has no route, workers.dev address or preview URL (#226 adds admin.norduo.com)', () => {
    const config = unstable_readConfig({ config: join(root, 'wrangler.jsonc') })
    expect(config.workers_dev).toBe(false)
    expect(config.preview_urls).toBe(false)
    expect(config.route).toBeUndefined()
    expect(config.routes ?? []).toEqual([])
    expect(config.definedEnvironments ?? []).toEqual([])
  })

  it('binds billing’s Admin entrypoint, never the routes a site uses', () => {
    const config = unstable_readConfig({ config: join(root, 'wrangler.jsonc') })
    expect(config.services).toEqual([
      { binding: 'BILLING', service: 'norduo-billing', entrypoint: 'Admin' },
    ])
  })

  it('is not deployed by CI: billing, which it binds, is not there to bind', async () => {
    const { scripts } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(Object.keys(scripts).filter((name) => name.startsWith('deploy'))).toEqual([])
  })
})
