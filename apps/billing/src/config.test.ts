import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'
import { unstable_readConfig } from 'wrangler'

const root = join(import.meta.dirname, '..')

describe('billing has no public route', () => {
  it('has no route, workers.dev address or preview URL, in any environment', () => {
    const config = unstable_readConfig({ config: join(root, 'wrangler.jsonc') })
    expect(config.workers_dev).toBe(false)
    expect(config.preview_urls).toBe(false)
    expect(config.route).toBeUndefined()
    expect(config.routes ?? []).toEqual([])
    // An environment would need the same checks; there is none.
    expect(config.definedEnvironments ?? []).toEqual([])
  })

  it('is not deployed by CI: the deploy job runs every package script of that name', async () => {
    const { scripts } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(Object.keys(scripts).filter((name) => name.startsWith('deploy'))).toEqual([])
  })
})
