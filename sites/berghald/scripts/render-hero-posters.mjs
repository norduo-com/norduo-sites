// Renders the hero posters: the scene's final frame, once per framing preset, into
// public/hero/poster-{sm,md,lg}.webp. Run it after the scene changes:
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
// The moment the wall is built and the plants are up, with the dog still watching.
const FINAL_FRAME = 23.0

// One per framing in `framingFor` (≤760, ≤1100, wider): CSS viewport, DPR the scene will use.
const posters = [
  // A phone on its side (short and wide), as in `framingFor`.
  { name: 'ls', width: 844, height: 358, dpr: 1.5 },
  // The phone in portrait: the page is tall, but the scene's box is 4:3.
  { name: 'sm', width: 440, height: 330, viewHeight: 900, dpr: 1.5 },
  { name: 'md', width: 1000, height: 720, dpr: 1.5 },
  { name: 'lg', width: 1440, height: 860, dpr: 1.5 },
]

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
  for (const { name, width, height, viewHeight = height, dpr } of posters) {
    // Reduced motion, so the page itself never loads the scene; we mount it by hand.
    const context = await browser.newContext({
      viewport: { width, height: viewHeight },
      deviceScaleFactor: dpr,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    // A blank page on the site's origin, so the scene chunk and the font load from the build.
    await page.route(`${base}/__poster`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>
          @font-face{font-family:Outfit;font-weight:600;src:url(/assets/${font})}
          html,body{margin:0;background:transparent}canvas{display:block;width:100vw;height:${height}px}
        </style><canvas></canvas>`,
      }),
    )
    await page.goto(`${base}/__poster`)
    await page.evaluate(() => document.fonts.load('600 62px Outfit'))
    await page.evaluate(
      async ({ chunk, start, width, viewHeight }) => {
        const { mount, framingFor } = await import(`/assets/${chunk}`)
        const canvas = document.querySelector('canvas')
        const scene = mount(canvas, { ...framingFor(width, viewHeight), start })
        scene.setActive(false)
        // Let the font repaint the truck's textures and the frame reach the screen.
        await document.fonts.ready
        await new Promise((resolve) => setTimeout(resolve, 500))
      },
      { chunk, start: FINAL_FRAME, width, viewHeight },
    )
    const png = await page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width, height },
    })
    await sharp(png)
      .webp({ quality: 80, alphaQuality: 90 })
      .toFile(join(out, `poster-${name}.webp`))
    console.log(`hero poster ${name}: ${String(width)}×${String(height)} @${String(dpr)}x`)
    await context.close()
  }
} finally {
  await browser.close()
}
