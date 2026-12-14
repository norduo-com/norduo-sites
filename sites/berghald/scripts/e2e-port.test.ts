import { describe, expect, it } from 'vitest'

import { e2ePorts } from './e2e-port'

describe('e2ePorts', () => {
  it('keeps 4173 and 4174 on CI', () => {
    expect(e2ePorts('/work/a', { CI: 'true' })).toEqual({ main: 4173, production: 4174 })
  })

  it('gives each checkout its own ports, the same on every load', () => {
    const a = e2ePorts('/work/a', {})
    const b = e2ePorts('/work/b', {})
    expect(e2ePorts('/work/a', {})).toEqual(a)
    expect(a.main).not.toBe(b.main)
    expect(a.main).toBeGreaterThanOrEqual(20000)
    expect(a.main).toBeLessThan(30000)
    expect(a.main % 2).toBe(0)
    expect(a.production).toBe(a.main + 1)
  })

  it('moves the production port along with E2E_PORT', () => {
    const env = { CI: '1', E2E_PORT: '5001' }
    expect(e2ePorts('/work/a', env)).toEqual({ main: 5001, production: 5002 })
  })

  it('takes E2E_PORT and E2E_PRODUCTION_PORT over both', () => {
    const env = { CI: '1', E2E_PORT: '5001', E2E_PRODUCTION_PORT: '6000' }
    expect(e2ePorts('/work/a', env)).toEqual({ main: 5001, production: 6000 })
  })
})
