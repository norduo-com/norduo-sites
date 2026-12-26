import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium, type Route } from '@playwright/test'

import { defaultList, emptyResult, isSource, offlineContext, settle, watch } from './check'
import { redact } from './text'

/** The window's width: the email designs' own. A page wider than the window keeps its width. */
const WIDTH = 760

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
        // As low as can be, so a full-page picture is as tall as the page and no taller.
        await page.setViewportSize({ width: options.width ?? WIDTH, height: 1 })
        await page.goto(pathToFileURL(join(dir, file)).href)
        if (await page.evaluate<boolean>('Boolean(window.mockupFrames)')) {
          taken.skipped.push(file)
          continue
        }
        await settle(page, loading)
        const shot = join(dir, file.replace(/\.html?$/i, '.png'))
        await page.screenshot({ path: shot, fullPage: true, animations: 'disabled' })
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
