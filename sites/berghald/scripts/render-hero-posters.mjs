// Renders the hero posters: the scene's FIRST frame (time = the framing's `start`, exactly what
// the live canvas draws first), once per framing, into public/hero/poster-{ls,sm,md,lg}.webp.
// Each is drawn centred, with the framing's zoom but no shift, on a canvas wider than any box.
// app.css (.hero-poster-img) scales and shifts it to match the live camera at any box size, so
// the poster and the first frame line up. A test compares them (e2e/home.spec.ts). Run it after the scene changes:
//
//   pnpm --filter berghald build
//   pnpm --filter berghald preview --port 4173 &
//   pnpm --filter berghald hero:posters            # BASE_URL=http://localhost:4173 by default
//
// The scene is procedural (no photos), so the posters are neutral assets and are committed.
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { chromium } from '@playwright/test'
import sharp from 'sharp'

const base = process.env.BASE_URL ?? 'http://localhost:4173'
const root = new URL('..', import.meta.url).pathname
const out = join(root, 'public/hero')
// One per framing in `framingFor`. `width` × `viewHeight` is the viewport the framing is chosen
// by. The canvas is `height * z` tall and `aspect` times as wide as `height`, and the camera is
// `z` times farther away: extra headroom for boxes that show more of the scene than the
// reference (a box narrower than 1.45:1 sees more height). app.css scales the image by the
// same `--z`, so keep the two in step.
const posters = [
  // A phone on its side (short and wide).
  { name: 'ls', width: 844, viewHeight: 358, height: 358, aspect: 2.4, z: 1 },
  // The phone in portrait: the page is tall, but the scene's box is 4:3.
  { name: 'sm', width: 440, viewHeight: 900, height: 330, aspect: 2, z: 1.0875 },
  { name: 'md', width: 1000, viewHeight: 1100, height: 560, aspect: 1.7, z: 1.8 },
  { name: 'lg', width: 1440, viewHeight: 900, height: 860, aspect: 2.4, z: 1 },
]
const DPR = 1.5

const chunk = readdirSync(join(root, 'build/client/assets')).find((f) =>
  /^hero-scene-.*\.js$/.test(f),
)
if (!chunk) throw new Error('No hero-scene chunk in build/client/assets. Run the build first.')

const font = readdirSync(join(root, 'build/client/assets')).find((f) =>
  /^outfit-latin-600-normal-.*\.woff2$/.test(f),
)
if (!font) throw new Error('No Outfit 600 font in build/client/assets.')

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  for (const { name, width, viewHeight, height: baseHeight, aspect, z } of posters) {
    const height = Math.round(baseHeight * z)
    const canvasWidth = Math.round(height * aspect)
    // Reduced motion, so the page itself never loads the scene; we mount it by hand.
    const context = await browser.newContext({
      viewport: { width, height: viewHeight },
      deviceScaleFactor: DPR,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    // A blank page on the site's origin, so the scene chunk and the font load from the build.
    await page.route(`${base}/__poster`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>
          @font-face{font-family:Outfit;font-weight:600;src:url(/assets/${font})}
          html,body{margin:0;background:transparent}
          canvas{display:block;width:${canvasWidth}px;height:${height}px}
        </style><canvas></canvas>`,
      }),
    )
    await page.goto(`${base}/__poster`)
    await page.evaluate(() => document.fonts.load('600 62px Outfit'))
    await page.evaluate(
      async ({ chunk, width, viewHeight, z }) => {
        const { mount, framingFor } = await import(`/assets/${chunk}`)
        const canvas = document.querySelector('canvas')
        // Same zoom and start as the live scene; no shift, the stylesheet adds that.
        const { zoom, start } = framingFor(width, viewHeight)
        const scene = mount(canvas, { zoom: zoom * z, start })
        scene.setActive(false)
        // Let the font repaint the truck's textures and the frame reach the screen.
        await document.fonts.ready
        await new Promise((resolve) => setTimeout(resolve, 500))
      },
      { chunk, width, viewHeight, z },
    )
    const png = await page.screenshot({
      omitBackground: true,
      fullPage: true,
      clip: { x: 0, y: 0, width: canvasWidth, height },
    })
    await sharp(png)
      .webp({ quality: 80, alphaQuality: 90 })
      .toFile(join(out, `poster-${name}.webp`))
    console.log(`hero poster ${name}: ${String(canvasWidth)}×${String(height)} @${String(DPR)}x`)
    await context.close()
  }
} finally {
  await browser.close()
}
