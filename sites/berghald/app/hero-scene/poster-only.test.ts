import { describe, expect, it } from 'vitest'

import { posterOnly } from './poster-only'

const ok = { reducedMotion: false, hasWebGL: true }

describe('posterOnly', () => {
  it('loads the scene on a normal connection', () => {
    expect(posterOnly(ok)).toBe(false)
    expect(posterOnly({ ...ok, connection: { effectiveType: '4g' } })).toBe(false)
  })
  it('stays on the poster for reduced motion', () => {
    expect(posterOnly({ ...ok, reducedMotion: true })).toBe(true)
  })
  it('stays on the poster without WebGL', () => {
    expect(posterOnly({ ...ok, hasWebGL: false })).toBe(true)
  })
  it('stays on the poster for Save-Data and slow connections', () => {
    expect(posterOnly({ ...ok, connection: { saveData: true } })).toBe(true)
    expect(posterOnly({ ...ok, connection: { effectiveType: '2g' } })).toBe(true)
    expect(posterOnly({ ...ok, connection: { effectiveType: 'slow-2g' } })).toBe(true)
  })
})
