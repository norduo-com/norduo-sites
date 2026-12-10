import { describe, expect, it } from 'vitest'

import { createCmsApi } from './index'
import { guardRunMode, runMode } from './run-mode'

describe('runMode', () => {
  it('is development only for exactly "development"', () => {
    expect(runMode({ ENVIRONMENT: 'development' })).toBe('development')
  })

  it('treats a missing or unknown value as production', () => {
    expect(runMode({})).toBe('production')
    expect(runMode({ ENVIRONMENT: undefined })).toBe('production')
    expect(runMode({ ENVIRONMENT: 'production' })).toBe('production')
    for (const value of [
      '',
      'dev',
      'Development',
      'DEVELOPMENT',
      ' development',
      'prod',
      'preview',
    ])
      expect(runMode({ ENVIRONMENT: value })).toBe('production')
  })

  it('refuses development on a host that is not local', () => {
    const env = { ENVIRONMENT: 'development' }
    expect(runMode(env, 'http://localhost:5173/')).toBe('development')
    expect(runMode(env, 'http://127.0.0.1:8787/admin')).toBe('development')
    expect(runMode(env, 'http://[::1]:4173/api/cms/admin/reset')).toBe('development')
    expect(runMode(env, 'https://berghald.is/')).toBe('production')
    expect(runMode(env, 'https://localhost.berghald.is/')).toBe('production')
    expect(runMode(env, 'https://berghald.is@localhost.evil.com/')).toBe('production')
    expect(runMode(env, 'not a url')).toBe('production')
  })

  it('never turns production into development', () => {
    expect(runMode({ ENVIRONMENT: 'production' }, 'http://localhost/')).toBe('production')
  })
})

describe('guardRunMode', () => {
  it('forces production for development off localhost, and leaves the rest alone', () => {
    const env = { ENVIRONMENT: 'development', DB: 'db' }
    expect(guardRunMode(env, 'https://berghald.is/')).toEqual({
      ENVIRONMENT: 'production',
      DB: 'db',
    })
    expect(guardRunMode(env, 'http://localhost:5173/')).toBe(env)
    const production = { ENVIRONMENT: 'production' }
    expect(guardRunMode(production, 'https://berghald.is/')).toBe(production)
  })
})

describe('createCmsApi on a deployed host', () => {
  const config = { site: { id: 'test', defaultLocale: 'is' }, collections: {} } as never

  it('keeps the admin closed when ENVIRONMENT=development reaches a real host', async () => {
    const app = createCmsApi(config)
    const env = { ENVIRONMENT: 'development' }
    expect((await app.request('https://berghald.is/admin/config', {}, env)).status).toBe(401)
    expect((await app.request('http://localhost/admin/config', {}, env)).status).not.toBe(401)
  })
})
