import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultList } from './check'

const script = join(import.meta.dirname, '../../config/check-private-strings.sh')

describe('defaultList', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('reads the same variable and default path as the git hook script', () => {
    // list=${VARIABLE:-$HOME/path}
    const found = /^list=\$\{(\w+):-\$HOME\/([^}]+)\}$/m.exec(readFileSync(script, 'utf8'))
    const [, variable = '', path = ''] = found ?? []
    expect(found, 'the script no longer sets `list` in this form').not.toBeNull()

    vi.stubEnv(variable, '/invented/list.txt')
    expect(defaultList()).toBe('/invented/list.txt')
    vi.stubEnv(variable, '')
    expect(defaultList()).toBe(join(homedir(), path))
  })
})
