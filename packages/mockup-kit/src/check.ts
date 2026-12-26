import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
  type Request,
  type Route,
} from '@playwright/test'

import { parseSource } from './source'
import { diffLines, findPrivate, redact } from './text'

/** The last reported round's text, kept beside the mock-ups so the next round can compare. */
const ROUND = 'round-text.json'
const TEXT_FILES = /\.(html?|[cm]?js|css|svg|md|json|txt|eml)$/i
const SETTLE =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important}'
/** Google Fonts: its stylesheets and font files are the only requests that leave the machine. */
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])
/** Reading the URL's hash, or styling by it: how a page switches states with it. */
const HASH_STATES = new RegExp(
  [
    'hashchange',
    String.raw`\blocation\??\.hash\b`,
    String.raw`\blocation\s*\[\s*['"\x60]hash`,
    String.raw`\blocation(?:\.href)?\.split\(\s*['"\x60]#`,
    String.raw`\bnew URL\(\s*(?:window\.|document\.)?location(?:\.href)?\s*\)\.hash\b`,
    String.raw`\{[^{}]*\bhash\b[^{}]*\}\s*=\s*(?:window\.|document\.)?location\b`,
    String.raw`:target(?![\w-])`,
  ].join('|'),
)

/** Whether a request may go out. Google sees its URL, so that must hold no private string. */
export function isFont(
  request: Pick<Request, 'url' | 'method' | 'resourceType'>,
  list: string | null,
): boolean {
  const { protocol, host } = new URL(request.url())
  return (
    protocol === 'https:' &&
    FONT_HOSTS.has(host) &&
    request.method() === 'GET' &&
    ['stylesheet', 'font'].includes(request.resourceType()) &&
    (list === null || findPrivate(list, request.url()).length === 0)
  )
}

/** Gets a font from Google. A redirect would be followed past `isFont`, so none is. */
export async function fromGoogle(route: Route) {
  const response = await route.fetch({ maxRedirects: 0, timeout: 8000 })
  if (response.ok()) await route.fulfill({ response })
  else await route.abort()
}

/** The same list as the pre-commit check: one string per line, outside the repo. */
export function defaultList(): string {
  const set = process.env.NORDUO_PRIVATE_STRINGS
  // An empty variable falls back too, as `:-` does in the shell check.
  return set === undefined || set === ''
    ? join(homedir(), 'repos/norduo-content/norduo/private-strings.txt')
    : set
}

export interface CheckOptions {
  dir: string
  /** Where screenshots go; a temp folder, emptied first, unless given. */
  out?: string
  /** Widths for pages that declare no frames of their own. */
  widths?: number[]
  /** Keep this run's text as the round to compare the next one with. */
  saveRound?: boolean
  privateList?: string
  /** Answers an allowed font request: Google, unless a test stands in. */
  serveFont?: (route: Route) => Promise<void>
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
export interface Result {
  text: string
  errors: string[]
  problems: string[]
  /** Worth a look, but no defect. */
  notes: string[]
  /** The font hosts that answered. */
  fonts: string[]
}

interface Declared {
  states: string[] | null
  labels: Record<string, string> | null
  frames: Record<string, [number, number]> | null
  kit: boolean
}

export const emptyResult = (): Result => ({
  text: '',
  errors: [],
  problems: [],
  notes: [],
  fonts: [],
})

/** A browser context that nothing but Google Fonts leaves, whatever a mock-up asks for. */
export async function offlineContext(
  browser: Browser,
  list: string | null,
  serveFont: (route: Route) => Promise<void> = fromGoogle,
) {
  const context = await browser.newContext()
  await context.route(/^(https?|wss?):/, async (route) => {
    if (!isFont(route.request(), list)) return route.abort()
    // Offline, or the page has moved on: the failed request is what gets reported.
    await serveFont(route).catch(() => route.abort().catch(() => undefined))
  })
  return context
}

/** Collects what a page does wrong. Returns whether a font request is still on its way. */
export async function watch(page: Page, list: string | null, result: () => Result) {
  const network = (url: string) => result().problems.push(`network: the page requests ${url}`)
  const pending = new Set<Request>()
  page.on('requestfailed', (request) => {
    pending.delete(request)
    // A missing script, stylesheet, image or font beside the mock-up.
    if (request.url().startsWith('file:')) {
      result().problems.push(`file: ${request.url().replace(/^.*\//, '')} did not load`)
    } else if (
      // A load cut short by the next state is not a failure.
      isFont(request, list) &&
      request.failure()?.errorText !== 'net::ERR_ABORTED'
    ) {
      result().problems.push(`font: ${request.url()} did not load`)
    }
  })
  page.on('requestfinished', (request) => {
    pending.delete(request)
    if (isFont(request, list)) result().fonts.push(new URL(request.url()).host)
  })
  // Sockets are not requests to Playwright, and the context's route doesn't see them.
  await page.routeWebSocket(/.*/, (socket) => {
    network(socket.url())
    void socket.close()
  })
  page.on('pageerror', (error) => result().errors.push(error.message))
  page.on('console', (message) => {
    // A refused request is reported as one, below.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      result().errors.push(message.text())
    }
  })
  page.on('request', (request) => {
    if (/^(file|data|blob|about):/.test(request.url())) return
    if (isFont(request, list)) pending.add(request)
    else network(request.url())
  })
  return () => pending.size > 0
}

/** Stops animations, then waits for the page's first scripts, its fonts and its images. */
export async function settle(page: Page, loading: () => boolean) {
  await page.addStyleTag({ content: SETTLE })
  // Long enough for a script's first timeout to throw, or to ask for a font.
  await page.waitForTimeout(100)
  // `fonts.ready` does not wait for a stylesheet that a script added.
  for (let waited = 0; loading() && waited < 10_000; waited += 50) await page.waitForTimeout(50)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)))
  })
}

async function look(page: Page, shot: string, result: Result, loading: () => boolean) {
  await settle(page, loading)
  const source = readFileSync(join(import.meta.dirname, 'browser/inspect.js'), 'utf8')
  const found = await page.evaluate<Pick<Result, 'text' | 'problems' | 'notes'>>(source)
  result.text = found.text
  result.problems.push(...found.problems)
  result.notes.push(...found.notes)
  await page.screenshot({ path: shot, fullPage: true, animations: 'disabled' })
}

interface Target {
  state: string
  width: number
  result: Result
}

/** Whether the page, or a script or stylesheet beside it, goes by the URL's hash. */
async function usesHash(page: Page, path: string): Promise<boolean> {
  const linked = await page.evaluate<string[]>(
    `[...document.querySelectorAll('script[src], link[rel~=stylesheet]')].map((el) => el.src || el.href)`,
  )
  // `//host/x.css` in a file is `file://host/x.css`, which is no path on this machine.
  const beside = linked.filter((url) => url.startsWith('file:///')).map((url) => fileURLToPath(url))
  return [path, ...beside].some(
    (file) =>
      statSync(file, { throwIfNoEntry: false })?.isFile() &&
      HASH_STATES.test(readFileSync(file, 'utf8')),
  )
}

interface Checked {
  targets: Target[]
  /** A page that sets no state list, and whether it goes by the URL's hash. */
  unlisted?: 'hash' | 'plain'
}

async function checkFile(
  context: BrowserContext,
  path: string,
  widths: number[],
  list: string | null,
  shot: (state: string, width: number) => string,
): Promise<Checked> {
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  let current = emptyResult()
  const loading = await watch(page, list, () => current)

  const url = pathToFileURL(path).href
  const opened = current
  let declared: Declared
  let unlisted: Checked['unlisted']
  try {
    await page.goto(url)
    declared = await page.evaluate<Declared>(`({
      states: window.mockupStates ?? null,
      labels: window.mockupLabels ?? null,
      frames: window.mockupFrames ?? null,
      kit: typeof window.mockupDocument === 'function',
    })`)
    // An empty list is a list: it says the page has one state, whatever it does with the hash.
    if (declared.states === null) unlisted = (await usesHash(page, path)) ? 'hash' : 'plain'
  } catch (error) {
    // One page that hangs must not end the run for the rest.
    opened.errors.push(`did not load: ${String(error).split('\n')[0] ?? ''}`)
    await page.close()
    return { targets: [{ state: '', width: widths[0] ?? 1280, result: opened }] }
  }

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
      current = emptyResult()
      const target = { state, width, result: current }
      targets.push(target)
      try {
        await page.goto('about:blank')
        await page.setViewportSize({ width, height })
        const document = documents.get(state)
        if (document === undefined) await page.goto(state ? `${url}#${state}` : url)
        else await page.setContent(document)
        await look(page, shot(state, width), current, loading)
        // The label is part of the wording, so a changed one shows in the round's difference.
        const label = declared.labels?.[state]
        if (label) current.text = `Label: ${label}\n${current.text}`
      } catch (error) {
        current.errors.push(`did not load: ${String(error).split('\n')[0] ?? ''}`)
      }
    }
  }
  // Errors from the page's first load, before any state was picked.
  targets[0]?.result.errors.unshift(...opened.errors)
  targets[0]?.result.problems.unshift(...opened.problems)
  await page.close()
  return { targets, ...(unlisted && { unlisted }) }
}

/** A file in the kit's source format: it is built, not opened. */
export function isSource(path: string): boolean {
  try {
    parseSource(readFileSync(path, 'utf8'))
    return true
  } catch {
    // Anything else is a mock-up to check.
    return false
  }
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
  const html = readdirSync(dir)
    .filter((file) => /\.html?$/i.test(file))
    .sort()
  const sources = html.filter((file) => isSource(join(dir, file)))
  const pages = html.filter((file) => !sources.includes(file))
  if (pages.length === 0) throw new Error(`No mock-ups (.html) in ${dir}`)

  // The hash keeps two folders of one name, or two sessions, out of each other's screenshots.
  const hash = createHash('sha1').update(dir).digest('hex').slice(0, 8)
  const out = resolve(options.out ?? join(tmpdir(), 'mockup-check', `${basename(dir)}-${hash}`))
  if (!options.out) rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })

  const errors = new Map<string, Found>()
  const problems = new Map<string, Found>()
  const remarks = new Map<string, Found>()
  const notes = sources.map((file) => `${file}: a build source, not checked as a page.`)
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

  let undeclared = 0
  const browser = await chromium.launch()
  try {
    const context = await offlineContext(browser, list, options.serveFont)
    for (const file of pages) {
      const stem = file.replace(/\.html?$/i, '')
      const { targets, unlisted } = await checkFile(
        context,
        join(dir, file),
        options.widths ?? [1280],
        list,
        (s, w) => join(out, `${[stem, s, w].filter(Boolean).join('-')}.png`),
      )
      if (unlisted === 'plain') undeclared++
      if (unlisted === 'hash') {
        const message =
          'states: the page goes by the URL hash but sets no window.mockupStates, so only its opening view was checked'
        collect(problems, file, message)
      }
      const fonts = [...new Set(targets.flatMap(({ result }) => result.fonts))].sort()
      if (fonts.length > 0) notes.push(`${file}: loaded from ${fonts.join(', ')}.`)
      for (const { state, width, result } of targets) {
        for (const note of result.notes) collect(remarks, file, note, state, width)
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

  notes.push(...lines(remarks))
  if (undeclared > 0) {
    notes.push(
      `Pages without window.mockupStates: ${String(undeclared)}. Only their opening view was checked.`,
    )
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
    // A state that failed has no text, and would show as all new next time.
    if (errors.size > 0) notes.push('Round not saved: fix the script errors first.')
    else {
      writeFileSync(roundPath, `${JSON.stringify(texts, null, 2)}\n`)
      notes.push(`Round saved to ${ROUND}.`)
    }
  }

  // Findings quote the page, so no listed string may survive into what is printed.
  const tidy = (line: string) =>
    (list === null ? line : redact(list, line))
      .replace(/"([^"\n]{40})[^"\n]+"/g, '"$1…"')
      .replace(/((?:requests|font:) \S{100})\S+/, '$1…')
      .replace(/(image: .{80}).+( did not load)/, '$1…$2')

  return {
    errors: lines(errors).map(tidy),
    problems: lines(problems).map(tidy),
    changes: changes.map((change) => (list === null ? change : redact(list, change))),
    notes: notes.map(tidy),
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
