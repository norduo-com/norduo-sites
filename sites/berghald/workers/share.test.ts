import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { buildTable, TABLE_FILE } from '../scripts/share-glyphs'
import { placement, textWidth, wrap } from './share'

describe('glyph table', () => {
  it('is up to date with the font (run `pnpm --filter berghald share:glyphs`)', () => {
    const committed = JSON.parse(readFileSync(TABLE_FILE, 'utf8')) as unknown
    expect(committed).toEqual(buildTable())
  })

  it('has the Icelandic letters and quotes', () => {
    const { glyphs } = buildTable()
    for (const ch of 'þðæöáéíóúýÞÐÆÖÁÉÍÓÚÝ„“–') expect(glyphs[ch]?.[0]).toBeGreaterThan(0)
  })
})

describe('wrap', () => {
  it('keeps a short title on one line', () => {
    expect(wrap('Hellulögn', 76, 1040)).toEqual(['Hellulögn'])
  })

  it('breaks at spaces so every line fits', () => {
    const lines = wrap('Hellulögn og grjóthleðsla í garði í Þingholtunum', 76, 1040)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(textWidth(line, 76)).toBeLessThanOrEqual(1040)
  })

  it('stops at three lines with an ellipsis', () => {
    const lines = wrap(Array(40).fill('Þórsmörk').join(' '), 76, 1040)
    expect(lines).toHaveLength(3)
    expect(lines[2]?.endsWith('…')).toBe(true)
  })

  it('cuts a single word that is wider than the picture', () => {
    const [line] = wrap('Ð'.repeat(80), 76, 1040)
    expect(line?.endsWith('…')).toBe(true)
    expect(textWidth(line ?? '', 76)).toBeLessThanOrEqual(1040)
  })
})

describe('placement', () => {
  it('lifts a line with descenders less than one without, so baselines match', () => {
    const flat = placement('Hella', 76, 80, 100)
    const deep = placement('Þjóð gýg', 76, 80, 100)
    expect(deep.bottom).toBeLessThan(flat.bottom)
  })

  it('moves left by the first glyph bearing', () => {
    expect(placement('Hella', 76, 80, 100).left).toBeGreaterThan(80)
  })
})
