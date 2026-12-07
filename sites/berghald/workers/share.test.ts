import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import pkg from '../package.json'
import { buildTable, TABLE_FILE } from '../scripts/share-glyphs'
import { cardLayout, OUTFIT_VERSION, placement, textWidth, wrap } from './share'

describe('glyph table', () => {
  it('is up to date with the font (run `pnpm --filter berghald share:glyphs`)', () => {
    const committed = JSON.parse(readFileSync(TABLE_FILE, 'utf8')) as unknown
    expect(committed).toEqual(buildTable())
  })

  it('has the Icelandic letters and quotes', () => {
    const table = buildTable()
    for (const weight of [400, 700] as const)
      for (const ch of 'þðæöáéíóúýÞÐÆÖÁÉÍÓÚÝ„“–')
        expect(table[weight]?.[ch]?.[0]).toBeGreaterThan(0)
  })

  it('is built from the Outfit version the layout fetches', () => {
    expect(pkg.dependencies['@fontsource/outfit']).toBe(OUTFIT_VERSION)
  })
})

describe('wrap', () => {
  it('keeps a short title on one line', () => {
    expect(wrap('Hellulögn', 51, 554)).toEqual(['Hellulögn'])
  })

  it('breaks at spaces so every line fits', () => {
    const lines = wrap('Hellulögn og grjóthleðsla í garði í Þingholtunum', 51, 554)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(textWidth(line, 51)).toBeLessThanOrEqual(554)
  })

  it('stops at three lines with an ellipsis', () => {
    const lines = wrap(Array(40).fill('Þórsmörk').join(' '), 51, 554)
    expect(lines).toHaveLength(3)
    expect(lines[2]?.endsWith('…')).toBe(true)
  })

  it('cuts a single word that is wider than the picture', () => {
    const [line] = wrap('Ð'.repeat(80), 51, 554)
    expect(line?.endsWith('…')).toBe(true)
    expect(textWidth(line ?? '', 51)).toBeLessThanOrEqual(554)
  })
})

describe('placement', () => {
  it('lifts a line with descenders less than one without, so baselines match', () => {
    const flat = placement('Hella', 51, 77, 100)
    const deep = placement('Þjóð gýg', 51, 77, 100)
    expect(deep.bottom).toBeLessThan(flat.bottom)
  })

  it('moves left by the first glyph bearing', () => {
    expect(placement('Hella', 51, 77, 100).left).toBeGreaterThan(77)
  })
})

describe('card', () => {
  it("matches the prototype's one-line card (194 px high, kicker at 187)", () => {
    const one = cardLayout(1, true)
    expect(one.height).toBe(194)
    expect(one.kickerBaseline).toBe(187)
    expect(one.titleBaselines).toEqual([124])
  })

  it('grows by a line height per title line, and is shorter without a category', () => {
    expect(cardLayout(2, true).height).toBe(258)
    expect(cardLayout(2, true).titleBaselines).toEqual([188, 124])
    expect(cardLayout(1, false).height).toBeLessThan(194)
  })

  it('fits the prototype title on one line', () => {
    expect(wrap('Hellulögn og tröppugerð', 51, 554)).toHaveLength(1)
  })
})
