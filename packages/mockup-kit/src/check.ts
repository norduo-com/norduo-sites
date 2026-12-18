import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { type BrowserContext, chromium, type Page } from '@playwright/test'

import { diffLines, findPrivate } from './text'

/** The last reported round's text, kept beside the mock-ups so the next round can compare. */
const ROUND = 'round-text.json'
const TEXT_FILES = /\.(html?|[cm]?js|css|svg|md|json|txt|eml)$/i
const SETTLE =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important}'

/** The same list as the pre-commit check: one string per line, outside the repo. */
const defaultList = () =>
  process.env.NORDUO_PRIVATE_STRINGS ??
  join(homedir(), 'repos/norduo-content/norduo/private-strings.txt')

export interface CheckOptions {
  dir: string
  /** Where screenshots go; a temp folder, emptied first, unless given. */
  out?: string
  /** Widths for pages that declare no frames of their own. */
  widths?: number[]
  /** Keep this run's text as the round to compare the next one with. */
  saveRound?: boolean
  privateList?: string
}

export interface Report {
  /** Script errors: everything else may follow from them. */
  errors: string[]
  problems: string[]
  /** Text differences from the saved round, one block per state. */
  changes: string[]
  notes: string[]
  states: number
  out: string
}

/** What one load of one state found. */
interface Result {
  text: string
  errors: string[]
  problems: string[]
}

interface Declared {
  states: string[] | null
  frames: Record<string, [number, number]> | null
  kit: boolean
}

function watch(page: Page, result: () => Result) {
  page.on('pageerror', (error) => result().errors.push(error.message))
  page.on('console', (message) => {
    // A refused request is reported as one, below.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      result().errors.push(message.text())
    }
  })
  page.on('request', (request) => {
    if (!/^(file|data|blob|about):/.test(request.url())) {
      result().problems.push(`network: the page requests ${request.url().slice(0, 100)}`)
    }
  })
}

async function look(page: Page, shot: string, result: Result) {
  await page.addStyleTag({ content: SETTLE })
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)))
  })
  // Long enough for a script's first timeout to throw.
  await page.waitForTimeout(100)
  const source = readFileSync(join(import.meta.dirname, 'browser/inspect.js'), 'utf8')
  const found = await page.evaluate<{ text: string; problems: string[] }>(source)
  result.text = found.text
  result.problems.push(...found.problems)
  await page.screenshot({ path: shot, fullPage: true, animations: 'disabled' })
}

interface Target {
  state: string
  width: number
  result: Result
}

async function checkFile(
  context: BrowserContext,
  path: string,
  widths: number[],
  shot: (state: string, width: number) => string,
): Promise<Target[]> {
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const empty = (): Result => ({ text: '', errors: [], problems: [] })
  let current = empty()
  watch(page, () => current)

  const url = pathToFileURL(path).href
  const opened = current
  await page.goto(url)
  const declared = await page.evaluate<Declared>(`({
    states: window.mockupStates ?? null,
    frames: window.mockupFrames ?? null,
    kit: typeof window.mockupDocument === 'function',
  })`)

  const states = declared.states?.length ? declared.states : ['']
  const sizes: [number, number][] = declared.frames
    ? Object.values(declared.frames)
    : widths.map((width) => [width, 900])
  // A built mock-up hands over each state as a document of its own.
  const documents = new Map<string, string>()
  if (declared.kit) {
    for (const state of states) {
      documents.set(
        state,
        await page.evaluate<string>(`window.mockupDocument(${JSON.stringify(state)})`),
      )
    }
  }

  const targets: Target[] = []
  for (const [width, height] of sizes) {
    for (const state of states) {
      current = empty()
      const target = { state, width, result: current }
      targets.push(target)
      try {
        await page.goto('about:blank')
        await page.setViewportSize({ width, height })
        const document = documents.get(state)
        if (document === undefined) await page.goto(state ? `${url}#${state}` : url)
        else await page.setContent(document)
        await look(page, shot(state, width), current)
      } catch (error) {
        current.errors.push(`did not load: ${String(error).split('\n')[0] ?? ''}`)
      }
    }
  }
  // Errors from the page's first load, before any state was picked.
  targets[0]?.result.errors.unshift(...opened.errors)
  targets[0]?.result.problems.unshift(...opened.problems)
  await page.close()
  return targets
}

const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => TEXT_FILES.test(file) && file !== ROUND)
    .sort()

/** A finding, and the states and widths of a file it shows at. */
interface Found {
  file: string
  message: string
  states: Set<string>
  widths: Set<number>
}

function collect(
  found: Map<string, Found>,
  file: string,
  message: string,
  state?: string,
  width?: number,
) {
  const key = `${file}\n${message}`
  const entry = found.get(key) ?? { file, message, states: new Set(), widths: new Set() }
  found.set(key, entry)
  if (state) entry.states.add(state)
  if (width) entry.widths.add(width)
}

/** One line per finding and file, however many states share it. */
const lines = (found: Map<string, Found>) =>
  [...found.values()].map(({ file, message, states, widths }) => {
    const [first, ...others] = states
    const where = others.length === 0 && first ? `${file}#${first}` : file
    const shared =
      others.length === 0
        ? ''
        : ` in ${states.size} states (${[...states].slice(0, 6).join(', ')}${states.size > 6 ? ', …' : ''})`
    const sizes = widths.size === 0 ? '' : ` [${[...widths].join(', ')}px]`
    return `${where}: ${message}${shared}${sizes}`
  })

export async function checkFolder(options: CheckOptions): Promise<Report> {
  const dir = resolve(options.dir)
  const pages = readdirSync(dir)
    .filter((file) => /\.html?$/i.test(file))
    .sort()
  if (pages.length === 0) throw new Error(`No .html files in ${dir}`)

  const out = resolve(options.out ?? join(tmpdir(), 'mockup-check', basename(dir)))
  if (!options.out) rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })

  const errors = new Map<string, Found>()
  const problems = new Map<string, Found>()
  const notes: string[] = []
  const texts: Record<string, string> = {}

  const listPath = options.privateList ?? defaultList()
  const list = existsSync(listPath) ? readFileSync(listPath, 'utf8') : null
  if (list === null) notes.push('Private strings: not checked, there is no list.')
  else {
    for (const file of filesIn(dir)) {
      const source = readFileSync(join(dir, file), 'utf8')
      // Line 0 is the file's name, which is not repeated in the report if it is the hit.
      for (const hit of findPrivate(list, `${file}\n${source}`)) {
        const name = hit.line === 1 ? 'A file name' : file
        const where = hit.line === 1 ? '' : ` in line ${hit.line - 1}`
        collect(problems, name, `private string${where} (line ${hit.entry} of the list)`)
      }
    }
  }

  const browser = await chromium.launch()
  try {
    const context = await browser.newContext()
    // Nothing leaves the machine, whatever a mock-up asks for.
    await context.route(/^(https?|wss?):/, (route) => route.abort())
    for (const file of pages) {
      const stem = file.replace(/\.html?$/i, '')
      const targets = await checkFile(context, join(dir, file), options.widths ?? [1280], (s, w) =>
        join(out, `${[stem, s, w].filter(Boolean).join('-')}.png`),
      )
      for (const { state, width, result } of targets) {
        for (const error of result.errors) collect(errors, file, error, state, width)
        for (const problem of result.problems) collect(problems, file, problem, state, width)
        // Text a script put together is not in the source files.
        for (const hit of list === null ? [] : findPrivate(list, result.text)) {
          const message = `private string on screen (line ${hit.entry} of the list)`
          collect(problems, file, message, state, width)
        }
        // The first width stands for the state's wording.
        texts[state ? `${file}#${state}` : file] ??= result.text
      }
    }
  } finally {
    await browser.close()
  }

  const roundPath = join(dir, ROUND)
  const changes: string[] = []
  if (existsSync(roundPath)) {
    const before = JSON.parse(readFileSync(roundPath, 'utf8')) as Record<string, string>
    for (const [key, text] of Object.entries(texts)) {
      const old = before[key]
      if (old === undefined) changes.push(`${key}: new state`)
      else {
        const diff = diffLines(old, text)
        if (diff.length > 0) changes.push([`${key}:`, ...diff.map((l) => `    ${l}`)].join('\n'))
      }
    }
    for (const key of Object.keys(before)) {
      if (!(key in texts)) changes.push(`${key}: removed`)
    }
    if (changes.length === 0) changes.push('No wording changed.')
  } else {
    notes.push('No saved round to compare with.')
  }
  if (options.saveRound) {
    writeFileSync(roundPath, `${JSON.stringify(texts, null, 2)}\n`)
    notes.push(`Round saved to ${ROUND}.`)
  }

  return {
    errors: lines(errors),
    problems: lines(problems),
    changes,
    notes,
    states: Object.keys(texts).length,
    out,
  }
}

export function formatReport(report: Report): string {
  const section = (title: string, items: string[]) =>
    items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `  ${item}`), '']
  const clean = report.errors.length + report.problems.length === 0
  return [
    ...section('Script errors (fix these first)', report.errors),
    ...section('Problems', report.problems),
    ...section('Text since the saved round', report.changes),
    ...report.notes,
    `${report.states} states, ${clean ? 'no problems' : 'see above'}. Screenshots: ${report.out}`,
  ].join('\n')
}
