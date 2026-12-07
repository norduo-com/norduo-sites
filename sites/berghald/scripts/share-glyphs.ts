/*
 * Builds the glyph tables for share images: `[advance, xMin, yMin, yMax]` per character of
 * Outfit 400 and 700, in 1/1000 em. The Images binding places a text layer by its ink box, so
 * the layout (workers/share.ts) needs these to wrap lines and to line baselines up.
 *
 *   pnpm --filter berghald share:glyphs          # rewrite workers/share-glyphs.json
 *
 * The WOFF files parsed here are the @fontsource/outfit files the layout points the Images
 * binding at (same version, as WOFF2 on jsDelivr). A test fails when the committed table is
 * out of date.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import opentype from 'opentype.js'

const require = createRequire(import.meta.url)
export const WEIGHTS = [400, 700] as const
export const TABLE_FILE = resolve(process.cwd(), 'workers/share-glyphs.json')

/** Basic Latin plus Icelandic letters and the punctuation Icelandic text uses. */
export const CHARS =
  ' !"#%&\'()*+,-./0123456789:;?@ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' +
  'ÁÉÍÓÚÝÞÆÖÐáéíóúýþæöð„“”‘’–—…·'

function tableOf(weight: number) {
  const file = require.resolve(
    `@fontsource/outfit/files/outfit-latin-${String(weight)}-normal.woff`,
  )
  const buffer = readFileSync(file)
  const font = opentype.parse(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  )
  const scale = 1000 / font.unitsPerEm
  const glyphs: Record<string, number[]> = {}
  for (const ch of CHARS) {
    const glyph = font.charToGlyph(ch)
    if (glyph.index === 0) throw new Error(`Outfit ${String(weight)} has no glyph for ${ch}`)
    const box = glyph.getBoundingBox()
    glyphs[ch] = [glyph.advanceWidth ?? 0, box.x1, box.y1, box.y2].map((n) => Math.round(n * scale))
  }
  return glyphs
}

export const buildTable = () => Object.fromEntries(WEIGHTS.map((w) => [w, tableOf(w)]))

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(TABLE_FILE, `${JSON.stringify(buildTable())}\n`)
}
