import { describe, expect, it } from 'vitest'

import { image, text, toggle } from '../fields'
import { rowsOf } from './rows'

const names = (fields: Parameters<typeof rowsOf>[0]) =>
  rowsOf(fields).map((row) => row.map(([name]) => name))

describe('rowsOf', () => {
  it('puts neighbouring photos, and neighbouring one-line inputs, side by side', () => {
    expect(
      names(
        Object.entries({
          name: text(),
          role: text(),
          about: text({ multiline: true }),
          main: image(),
          front: image(),
          phone: text(),
        }),
      ),
    ).toEqual([['name', 'role'], ['about'], ['main', 'front'], ['phone']])
  })

  it('leaves other kinds on their own', () => {
    expect(names(Object.entries({ a: toggle(), b: toggle() }))).toEqual([['a'], ['b']])
  })
})
