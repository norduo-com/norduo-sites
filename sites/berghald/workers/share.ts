import type { ShareImageHook, ShareRenderInput } from '@norduo/cms/server'

import { shareSpec } from '../app/share-spec'
import cms from '../cms.config'
import table from './share-glyphs.json'

/*
 * Layout of a project's share image (issue #47): the cover darkened, the title in Outfit 700
 * in up to three lines, "Berghald" above it. The Images binding draws each line as its own
 * text layer and places it by its ink box, so lines are wrapped and aligned here with the
 * glyph table (scripts/share-glyphs.ts): `[advance, xMin, yMin, yMax]` in 1/1000 em.
 */

const WIDTH = 1200
const HEIGHT = 630
const MARGIN = 80
const TITLE_SIZE = 76
const KICKER_SIZE = 32
const LINE_HEIGHT = 92
const MAX_LINES = 3
const FONT_PATH = '/fonts/outfit-latin-700.woff2'

type Glyph = readonly [number, number, number, number]
const glyphs = table.glyphs as unknown as Record<string, Glyph>
/** Used for a character the table doesn't have; wide enough that wrapping errs on the safe side. */
const UNKNOWN: Glyph = [650, 0, 0, 700]
const glyph = (ch: string): Glyph => glyphs[ch] ?? UNKNOWN

/** Width of `text` in px at `size`, without kerning (so never too small). */
export function textWidth(text: string, size: number): number {
  let em = 0
  for (const ch of text) em += glyph(ch)[0]
  return (em * size) / 1000
}

/** Greedy wrap into at most `MAX_LINES` lines that fit `maxWidth`; the last ends in "…" if cut. */
export function wrap(text: string, size: number, maxWidth: number): string[] {
  const fits = (s: string) => textWidth(s, size) <= maxWidth
  const lines: string[] = []
  let rest = text.split(/\s+/).filter(Boolean)
  while (rest.length > 0 && lines.length < MAX_LINES) {
    const last = lines.length === MAX_LINES - 1
    let line = ''
    let used = 0
    for (const word of rest) {
      const next = line ? `${line} ${word}` : word
      if (!fits(next) && line) break
      line = next
      used++
    }
    rest = rest.slice(used)
    if (last && rest.length > 0) {
      line = `${line} ${rest.join(' ')}`
      while (line.length > 1 && !fits(`${line}…`)) line = line.slice(0, -1).trimEnd()
      line = `${line}…`
      rest = []
    } else if (!fits(line)) {
      // A single word wider than the picture: cut it.
      while (line.length > 1 && !fits(`${line}…`)) line = line.slice(0, -1)
      line = `${line}…`
    }
    lines.push(line)
  }
  return lines
}

/**
 * Where to put a text layer so its first glyph's origin sits at `x` and its baseline at
 * `baseline` px above the picture's bottom edge: the layer is placed by what is inked, so the
 * left side moves by the first glyph's bearing and the bottom by the deepest descender.
 */
export function placement(line: string, size: number, x: number, baseline: number) {
  const first = glyph(line[0] ?? ' ')
  let deepest = 0
  for (const ch of line) deepest = Math.min(deepest, glyph(ch)[2])
  return {
    left: Math.round(x + (first[1] * size) / 1000),
    bottom: Math.round(baseline + (deepest * size) / 1000),
  }
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * The cover as the picture's input. Today this is the master (long edge ≤ 2560); the binding's
 * CPU cost grows with input bytes, so a ~1200 px derivative belongs here when masters prove
 * too big for Workers Free's 10 ms (see issue #47).
 */
async function coverInput(env: ShareRenderInput['env'], id: string) {
  const master = await env.MEDIA.get(`media/${id}.webp`)
  if (!master) throw new Error(`No master for cover ${id}`)
  return master.body as ReadableStream<Uint8Array>
}

export async function renderShareImage({
  title,
  coverId,
  origin,
  env,
}: ShareRenderInput): Promise<Uint8Array> {
  const { IMAGES } = env
  if (!IMAGES) throw new Error('No Images binding')
  if (!coverId) throw new Error('No cover')
  const font = { url: `${origin}${FONT_PATH}` }

  let image = IMAGES.input(await coverInput(env, coverId))
    .transform({ width: WIDTH, height: HEIGHT, fit: 'cover' })
    .transform({ brightness: 0.45 })

  const lines = wrap(title, TITLE_SIZE, WIDTH - MARGIN * 2)
  // The block of lines sits at the bottom, the kicker above it.
  const firstBaseline = MARGIN + (lines.length - 1) * LINE_HEIGHT
  lines.forEach((line, i) => {
    const at = placement(line, TITLE_SIZE, MARGIN, firstBaseline - i * LINE_HEIGHT)
    image = image.draw(IMAGES.text(line, { font, size: TITLE_SIZE, color: '#ffffff' }), at)
  })
  const kicker = placement(cms.site.name, KICKER_SIZE, MARGIN, firstBaseline + LINE_HEIGHT)
  image = image.draw(
    IMAGES.text(cms.site.name, { font, size: KICKER_SIZE, color: '#d8e6c8' }),
    kicker,
  )

  const out = await image.output({ format: 'image/jpeg', quality: 85 })
  return bytesOf(out.image())
}

export const shareImage: ShareImageHook = { spec: shareSpec, render: renderShareImage }
