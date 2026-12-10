import { describe, expect, it } from 'vitest'

import { safeHref } from './safe-href'

describe('safeHref', () => {
  it('keeps a site path and https, mailto and tel addresses', () => {
    expect(safeHref('/um-okkur')).toBe('/um-okkur')
    expect(safeHref('https://berghald.is/verkefni')).toBe('https://berghald.is/verkefni')
    expect(safeHref('mailto:berghald@berghald.is')).toBe('mailto:berghald@berghald.is')
    expect(safeHref('tel:+3546918944')).toBe('tel:+3546918944')
    expect(safeHref(' /um-okkur ')).toBe('/um-okkur')
  })

  it('refuses anything else, for content saved before links were validated', () => {
    for (const link of [
      undefined,
      '',
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:text/html,x',
      'http://berghald.is',
      '//evil.test',
      'berghald.is',
    ])
      expect(safeHref(link), String(link)).toBeUndefined()
  })
})
