import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium, type Route } from '@playwright/test'

import { defaultList, emptyResult, isSource, offlineContext, settle, watch } from './check'
import { redact } from './text'

/** The window's width: the email designs' own. A page wider than the window keeps its width. */
const WIDTH = 760
/** An ordinary window, so a page sized by its height (`100vh`) is laid out as a browser would. */
const HEIGHT = 900

/**
 * The page's own size. `scrollHeight` is never less than the window, so a page shorter than
 * that is measured by its root box instead.
 */
const SIZE = `(() => {
  const root = document.documentElement
  const box = Math.ceil(root.getBoundingClientRect().height)
  return {
    width: root.scrollWidth,
    height: root.scrollHeight > innerHeight || box === 0 ? root.scrollHeight : box,
  }
})()`

export interface ShotOptions {
  dir: string
  width?: number
  privateList?: string
  /** Answers an allowed font request: Google, unless a test stands in. */
  serveFont?: (route: Route) => Promise<void>
}

export interface Shots {
  /** The PNGs written. */
  shots: string[]
  /** Pages with frames: screen mock-ups, which have no one width. */
  skipped: string[]
  /** What makes a picture wrong: a script error, a missing file, a blocked request. */
  problems: string[]
}

/** Writes `<page>.png` beside each fixed-width page of a folder, as tall as the page is. */
export async function shootFolder(options: ShotOptions): Promise<Shots> {
  const dir = resolve(options.dir)
  const pages = readdirSync(dir)
    .filter((file) => /\.html?$/i.test(file) && !isSource(join(dir, file)))
    .sort()
  if (pages.length === 0) throw new Error(`No mock-ups (.html) in ${dir}`)

  const listPath = options.privateList ?? defaultList()
  const list = existsSync(listPath) ? readFileSync(listPath, 'utf8') : null
  const taken: Shots = { shots: [], skipped: [], problems: [] }
  const browser = await chromium.launch()
  try {
    const context = await offlineContext(browser, list, options.serveFont)
    for (const file of pages) {
      const page = await context.newPage()
      page.setDefaultTimeout(10_000)
      const result = emptyResult()
      const loading = await watch(page, list, () => result)
      try {
        await page.setViewportSize({ width: options.width ?? WIDTH, height: HEIGHT })
        await page.goto(pathToFileURL(join(dir, file)).href)
        if (await page.evaluate<boolean>('Boolean(window.mockupFrames)')) {
          taken.skipped.push(file)
          continue
        }
        await settle(page, loading)
        const shot = join(dir, file.replace(/\.html?$/i, '.png'))
        const size = await page.evaluate<{ width: number; height: number }>(SIZE)
        await page.screenshot({
          path: shot,
          fullPage: true,
          clip: { x: 0, y: 0, ...size },
          animations: 'disabled',
        })
        taken.shots.push(shot)
      } catch (error) {
        result.errors.push(`no picture: ${String(error).split('\n')[0] ?? ''}`)
      } finally {
        await page.close()
      }
      // A finding quotes the page, so no listed string may survive into what is printed.
      for (const found of new Set([...result.errors, ...result.problems])) {
        const line = `${file}: ${found}`
        taken.problems.push(list === null ? line : redact(list, line))
      }
    }
  } finally {
    await browser.close()
  }
  return taken
}
