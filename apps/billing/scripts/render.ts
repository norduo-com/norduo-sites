/*
 * Draws billing's emails and PDFs from invented data, to compare with the approved designs:
 *
 *   pnpm --filter @norduo/billing render <folder outside the repository>
 *
 * Each email comes out as `<name>.html`, `.txt`, `-desktop.png` and `-phone.png`, each PDF as
 * `<name>.pdf` and `.png` (`-2.png` and on for further pages). The PNGs are Chromium's; the PDF's
 * is drawn by pdf.js in it, as a viewer in a browser would.
 */
import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire, registerHooks } from 'node:module'
import { dirname, extname, join } from 'node:path'

import { type Browser, chromium } from '@playwright/test'

import type { Email } from '../src/mailer'
import { outputDir } from './output-dir'

// The designs' own width, and a common phone's.
const WIDTHS = { desktop: 760, phone: 390 }

// Wrangler gives an imported `.bin` as an ArrayBuffer; this does the same under Node.
registerHooks({
  load(url, context, nextLoad) {
    const { pathname } = new URL(url)
    if (!pathname.endsWith('.bin')) return nextLoad(url, context)
    const base64 = readFileSync(new URL(url)).toString('base64')
    return {
      format: 'module',
      shortCircuit: true,
      source: `export default Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0)).buffer`,
    }
  },
})

const PDF_VIEWER = `<!doctype html><body style="margin:0;background:#fff"><script type="module">
  import { getDocument, GlobalWorkerOptions } from '/build/pdf.mjs'
  GlobalWorkerOptions.workerSrc = '/build/pdf.worker.mjs'
  const doc = await getDocument({ url: '/document.pdf', standardFontDataUrl: '/standard_fonts/' })
    .promise
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    // A PDF point is 0.75 of a design pixel, so this draws at the design's own 794 × 1123.
    const viewport = page.getViewport({ scale: 4 / 3 })
    const canvas = document.body.appendChild(document.createElement('canvas'))
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    canvas.style.display = 'block'
    await page.render({ canvas, viewport }).promise
  }
  document.title = 'drawn'
</script>`

const PDFJS = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

/** The PNG of each page of the PDF at `file`. */
async function pdfPages(browser: Browser, file: string): Promise<Uint8Array[]> {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } })
  page.on('pageerror', (error) => {
    console.error(error)
  })
  // A made-up origin, so pdf.js and its worker load from node_modules without a server.
  await page.route('http://pdf.local/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: PDF_VIEWER })
    return route.fulfill({
      contentType: extname(path) === '.mjs' ? 'text/javascript' : 'application/octet-stream',
      body: await readFile(path === '/document.pdf' ? file : join(PDFJS, path)),
    })
  })
  await page.goto('http://pdf.local/')
  await page.waitForFunction('document.title === "drawn"')
  const pages: Uint8Array[] = []
  for (const canvas of await page.locator('canvas').all()) pages.push(await canvas.screenshot())
  await page.close()
  return pages
}

// Not `Buffer`: the Workers types this package is checked with declare it as `any`.
const base64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))

/** The email's HTML as one file, its inline pictures inside it. */
function standalone({ html, attachments }: Email): string {
  return attachments.reduce(
    (page, file) =>
      file.contentId
        ? page.replaceAll(
            `cid:${file.contentId}`,
            `data:${file.type};base64,${base64(file.content)}`,
          )
        : page,
    html,
  )
}

const out = outputDir(
  // pnpm passes a `--` through, and runs this in the package: relative paths start where typed.
  process.argv.slice(2).find((argument) => argument !== '--'),
  process.env.INIT_CWD ?? process.cwd(),
)
const { emails, pdfs } = await import('./examples')
await mkdir(out, { recursive: true })
const browser = await chromium.launch()
try {
  for (const [name, make] of Object.entries(pdfs)) {
    const file = join(out, `${name}.pdf`)
    await writeFile(file, await make())
    for (const [i, png] of (await pdfPages(browser, file)).entries()) {
      await writeFile(join(out, `${name}${i === 0 ? '' : `-${String(i + 1)}`}.png`), png)
    }
  }
  for (const [name, make] of Object.entries(emails)) {
    const email = await make()
    const html = standalone(email)
    await writeFile(join(out, `${name}.html`), html)
    await writeFile(join(out, `${name}.txt`), `${email.subject}\n\n${email.text}\n`)
    for (const [size, width] of Object.entries(WIDTHS)) {
      // A short window, so the full page is as tall as the email and no taller.
      const page = await browser.newPage({ viewport: { width, height: 100 } })
      await page.setContent(html)
      await page.screenshot({ path: join(out, `${name}-${size}.png`), fullPage: true })
      await page.close()
    }
  }
} finally {
  await browser.close()
}
console.log(`rendered to ${out}`)
