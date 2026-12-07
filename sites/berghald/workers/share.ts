import type { ShareImageHook, ShareRenderInput } from '@norduo/cms/server'

import { shareSpec } from '../app/share-spec'
import capPng from './share-cap.png?inline'
import table from './share-glyphs.json'
import logoPng from './share-logo.png?inline'
import whitePng from './share-white.png?inline'

/*
 * Layout of a project's share image (issue #47), after the prototype's og-verkefni-stakt: the
 * cover at full brightness, the white logo top left, and a white rounded card bottom left with
 * the category in green capitals, the title in Outfit Regular and the address below it.
 *
 * The Images binding draws shapes only as images, so the card is a rounded cap (flipped for
 * the bottom) around a stretched white pixel. It draws each line of text as its own layer and
 * places it by its ink box, so lines are wrapped and aligned here with the glyph tables
 * (scripts/share-glyphs.ts): `[advance, xMin, yMin, yMax]` in 1/1000 em.
 */

const WIDTH = 1200
const HEIGHT = 630
const LOGO = { left: 65, top: 55, width: 228 }
const CARD = { left: 40, bottom: 40, width: 628, radius: 36, pad: 37 }
const TITLE = { size: 51, line: 64, color: '#1d1d1b' }
const KICKER = { size: 18, color: '#2f5d3a' }
const URL_LINE = { size: 21, color: '#55524d', text: 'berghald.is/verkefni' }
const MAX_LINES = 3

/**
 * Outfit is fetched by the Images binding from here. The site's own origin won't do: PR
 * previews are wholly behind Access, which the binding can't pass. Pinned to the version the
 * glyph tables are built from (a test checks it).
 */
export const OUTFIT_VERSION = '5.2.8'
const fontUrl = (weight: Weight) =>
  `https://cdn.jsdelivr.net/npm/@fontsource/outfit@${OUTFIT_VERSION}/files/outfit-latin-${String(weight)}-normal.woff2`

type Weight = 400 | 700
type Glyph = readonly [number, number, number, number]
const tables = table as unknown as Record<Weight, Record<string, Glyph>>
/** Used for a character the table doesn't have; wide enough that wrapping errs on the safe side. */
const UNKNOWN: Glyph = [650, 0, 0, 700]
const glyph = (weight: Weight, ch: string): Glyph => tables[weight][ch] ?? UNKNOWN

/** Width of `text` in px at `size`, without kerning (so never too small). */
export function textWidth(text: string, size: number, weight: Weight = 400): number {
  let em = 0
  for (const ch of text) em += glyph(weight, ch)[0]
  return (em * size) / 1000
}

/** Greedy wrap into at most `MAX_LINES` lines that fit `maxWidth`; the last ends in "…" if cut. */
export function wrap(text: string, size: number, maxWidth: number, weight: Weight = 400): string[] {
  const fits = (s: string) => textWidth(s, size, weight) <= maxWidth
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
export function placement(
  line: string,
  size: number,
  x: number,
  baseline: number,
  weight: Weight = 400,
) {
  const first = glyph(weight, line[0] ?? ' ')
  let deepest = 0
  for (const ch of line) deepest = Math.min(deepest, glyph(weight, ch)[2])
  return {
    left: Math.round(x + (first[1] * size) / 1000),
    bottom: Math.round(baseline + (deepest * size) / 1000),
  }
}

/** Where everything on the card goes, in px from the picture's bottom-left. */
export function cardLayout(titleLines: number, hasLabel: boolean) {
  const extra = (titleLines - 1) * TITLE.line
  const urlBaseline = 78
  const titleBottom = 124 // baseline of the last title line
  const kickerBaseline = titleBottom + 63 + extra
  const top = hasLabel ? kickerBaseline + 47 : titleBottom + extra + 70
  return {
    urlBaseline,
    titleBaselines: Array.from(
      { length: titleLines },
      (_, i) => titleBottom + (titleLines - 1 - i) * TITLE.line,
    ),
    kickerBaseline,
    height: top - CARD.bottom,
  }
}

const bytesOfDataUri = (uri: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), (c) => c.charCodeAt(0))

const streamOf = (bytes: Uint8Array<ArrayBuffer>) =>
  new Response(bytes).body as ReadableStream<Uint8Array>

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
  label,
  coverId,
  env,
}: ShareRenderInput): Promise<Uint8Array> {
  const { IMAGES } = env
  if (!IMAGES) throw new Error('No Images binding')
  if (!coverId) throw new Error('No cover')
  const text = (content: string, size: number, color: string, weight: Weight) =>
    IMAGES.text(content, { font: { url: fontUrl(weight) }, size, color })

  const lines = wrap(title, TITLE.size, CARD.width - CARD.pad * 2)
  const layout = cardLayout(lines.length, Boolean(label))
  const cardTop = HEIGHT - CARD.bottom - layout.height
  const png = (uri: string) => IMAGES.input(streamOf(bytesOfDataUri(uri)))

  let image = IMAGES.input(await coverInput(env, coverId)).transform({
    width: WIDTH,
    height: HEIGHT,
    fit: 'cover',
  })
  image = image
    .draw(png(logoPng).transform({ width: LOGO.width }), { left: LOGO.left, top: LOGO.top })
    // The card: rounded top, a stretched white pixel, the same cap flipped for the bottom.
    .draw(png(capPng), { left: CARD.left, top: cardTop })
    .draw(
      png(whitePng).transform({
        width: CARD.width,
        height: layout.height - CARD.radius * 2,
        fit: 'squeeze',
      }),
      {
        left: CARD.left,
        top: cardTop + CARD.radius,
      },
    )
    .draw(png(capPng).transform({ flip: 'v' }), { left: CARD.left, bottom: CARD.bottom })

  const x = CARD.left + CARD.pad
  const draw = (content: string, size: number, color: string, weight: Weight, baseline: number) => {
    image = image.draw(
      text(content, size, color, weight),
      placement(content, size, x, baseline, weight),
    )
  }
  if (label)
    draw(label.toLocaleUpperCase('is'), KICKER.size, KICKER.color, 700, layout.kickerBaseline)
  lines.forEach((line, i) => {
    draw(line, TITLE.size, TITLE.color, 400, layout.titleBaselines[i] ?? 0)
  })
  draw(URL_LINE.text, URL_LINE.size, URL_LINE.color, 400, layout.urlBaseline)

  const out = await image.output({ format: 'image/jpeg', quality: 85 })
  return new Uint8Array(await new Response(out.image()).arrayBuffer())
}

export const shareImage: ShareImageHook = { spec: shareSpec, render: renderShareImage }
