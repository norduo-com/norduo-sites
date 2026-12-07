/*
 * Draws the two small PNGs the share image's white card is made of (workers/share.ts): the
 * images binding has no shapes, so the card is a rounded top cap, the same cap flipped for the
 * bottom, and a white pixel stretched between them to fit the text.
 *
 *   pnpm --filter berghald share:card
 */
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

export const CARD_WIDTH = 628
export const CARD_RADIUS = 36

function png(width: number, height: number, rgba: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  const rows = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 4 + 1)] = 0 // no filter
    rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** White, with the top corners rounded (anti-aliased by 4×4 sampling). */
export function capPng(): Buffer {
  const pixels = new Uint8Array(CARD_WIDTH * CARD_RADIUS * 4)
  const inside = (x: number, y: number) => {
    // Distance to the nearest corner centre, if the point is in that corner's square.
    const dx =
      x < CARD_RADIUS
        ? CARD_RADIUS - x
        : x > CARD_WIDTH - CARD_RADIUS
          ? x - (CARD_WIDTH - CARD_RADIUS)
          : 0
    const dy = CARD_RADIUS - y
    return dx * dx + dy * dy <= CARD_RADIUS * CARD_RADIUS
  }
  for (let y = 0; y < CARD_RADIUS; y++) {
    for (let x = 0; x < CARD_WIDTH; x++) {
      let hit = 0
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) if (inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) hit++
      pixels.set([255, 255, 255, Math.round((hit / 16) * 255)], (y * CARD_WIDTH + x) * 4)
    }
  }
  return png(CARD_WIDTH, CARD_RADIUS, pixels)
}

export const whitePng = () => png(1, 1, Uint8Array.of(255, 255, 255, 255))

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL('../workers/share-cap.png', import.meta.url), capPng())
  writeFileSync(new URL('../workers/share-white.png', import.meta.url), whitePng())
}
