import { describe, expect, it } from 'vitest'

import { periodText, periodYear } from './period'

const names = [
  '',
  'janúar',
  'febrúar',
  'mars',
  'apríl',
  'maí',
  'júní',
  'júlí',
  'ágúst',
  'september',
  'október',
  'nóvember',
]
const name = (n: number) => names[n] ?? String(n)

describe('periodText', () => {
  it('names the year once when the work stayed within it', () => {
    expect(periodText({ from: '2025-05', to: '2025-08' }, name)).toBe('maí – ágúst 2025')
  })

  it('names both years when it ran over new year', () => {
    expect(periodText({ from: '2024-11', to: '2025-02' }, name)).toBe(
      'nóvember 2024 – febrúar 2025',
    )
  })

  it('names a single month once', () => {
    expect(periodText({ from: '2025-05', to: '2025-05' }, name)).toBe('maí 2025')
  })
})

describe('a period stored before the content script ran', () => {
  const old = { from: 5, to: 8 } as unknown as { from: string; to: string }

  it('is left out, not an error', () => {
    expect(periodText(old, name)).toBeUndefined()
    expect(periodYear(old)).toBeUndefined()
  })
})

describe('periodYear', () => {
  it('is the year the work ended', () => {
    expect(periodYear({ from: '2024-11', to: '2025-02' })).toBe(2025)
    expect(periodYear(undefined)).toBeUndefined()
  })
})
