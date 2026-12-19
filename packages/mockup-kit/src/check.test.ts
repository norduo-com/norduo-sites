import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { Route } from '@playwright/test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultList, fromGoogle, isFont } from './check'

const script = join(import.meta.dirname, '../../config/check-private-strings.sh')

describe('isFont', () => {
  const asks = (url: string, resourceType = 'stylesheet', method = 'GET', list = '') =>
    isFont({ url: () => url, resourceType: () => resourceType, method: () => method }, list)

  it('lets a stylesheet or font file from Google Fonts out, and nothing else', () => {
    expect(asks('https://fonts.googleapis.com/css2?family=Outfit')).toBe(true)
    expect(asks('https://fonts.gstatic.com/s/outfit.woff2', 'font')).toBe(true)
    for (const url of [
      'http://fonts.googleapis.com/css',
      'https://fonts.googleapis.com.example.com/css',
      'https://example.com/fonts.googleapis.com',
      'https://fonts.googleapis.com:8443/css',
      'wss://fonts.gstatic.com/s',
    ]) {
      expect(asks(url), url).toBe(false)
    }
    expect(asks('https://fonts.gstatic.com/s', 'fetch')).toBe(false)
    expect(asks('https://fonts.gstatic.com/s', 'font', 'POST')).toBe(false)
  })

  it('keeps a listed string from being sent, however the URL writes it', () => {
    const url = 'https://fonts.googleapis.com/css2?text=Invented%20%C3%9Eing'
    expect(asks(url, 'stylesheet', 'GET', 'invented þing\n')).toBe(false)
  })
})

describe('fromGoogle', () => {
  const answer = async (status: number) => {
    const route = {
      fetch: vi.fn(() => Promise.resolve({ ok: () => status >= 200 && status < 300 })),
      fulfill: vi.fn(),
      abort: vi.fn(),
    }
    await fromGoogle(route as unknown as Route)
    return route
  }

  it('follows no redirect, and passes on only a successful answer', async () => {
    const found = await answer(200)
    expect(found.fetch).toHaveBeenCalledWith(expect.objectContaining({ maxRedirects: 0 }))
    expect(found.fulfill).toHaveBeenCalled()

    for (const status of [302, 404]) {
      const refused = await answer(status)
      expect(refused.fulfill).not.toHaveBeenCalled()
      expect(refused.abort).toHaveBeenCalled()
    }
  })
})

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
