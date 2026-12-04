/*
 * Builds the glyph table for share images: `[advance, xMin, yMin, yMax]` per character of
 * Outfit 700, in 1/1000 em. The Images binding places a text layer by its ink box, so the
 * layout (workers/share.ts) needs these to wrap lines and to line baselines up.
 *
 *   pnpm --filter berghald share:glyphs          # rewrite workers/share-glyphs.json
 *
 * The font is the same latin subset the site serves (public/fonts/outfit-latin-700.woff2);
 * the WOFF file parsed here is the same face from @fontsource/outfit. A test fails when the
 * committed table is out of date.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import opentype from 'opentype.js'

const require = createRequire(import.meta.url)
export const FONT_FILE = require.resolve('@fontsource/outfit/files/outfit-latin-700-normal.woff')
export const TABLE_FILE = resolve(process.cwd(), 'workers/share-glyphs.json')

/** Basic Latin plus Icelandic letters and the punctuation Icelandic text uses. */
export const CHARS =
  ' !"#%&\'()*+,-./0123456789:;?@ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' +
  'ÁÉÍÓÚÝÞÆÖÐáéíóúýþæöð„“”‘’–—…·'

export function buildTable() {
  const buffer = readFileSync(FONT_FILE)
  const font = opentype.parse(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  )
  const scale = 1000 / font.unitsPerEm
  const glyphs: Record<string, number[]> = {}
  for (const ch of CHARS) {
    const glyph = font.charToGlyph(ch)
    if (glyph.index === 0) throw new Error(`Outfit has no glyph for ${ch}`)
    const box = glyph.getBoundingBox()
    glyphs[ch] = [glyph.advanceWidth ?? 0, box.x1, box.y1, box.y2].map((n) => Math.round(n * scale))
  }
  return { unitsPerEm: 1000, glyphs }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(TABLE_FILE, `${JSON.stringify(buildTable())}\n`)
}
