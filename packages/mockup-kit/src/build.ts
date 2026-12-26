import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { parseSource, usedClasses } from './source'
import {
  classSelectors,
  compileTheme,
  inlineAssets,
  repoRoot,
  siteClasses,
  undefinedTokens,
} from './theme'

const SHELL_CSS = `
*{box-sizing:border-box}body{margin:0;padding:16px;background:#e6e6e3;color:#1b1d1f;font:14px/1.45 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin-bottom:12px}
select,button{font:inherit;height:32px;padding:0 12px;border:1px solid #b9bbb8;border-radius:8px;background:#fff;cursor:pointer}
button[aria-pressed=true]{background:#1b1d1f;color:#fff}
p{margin:0;flex:1 1 100%}small{color:#6a6e72}
#stage{margin:0 auto;overflow:hidden}
iframe{display:block;border:0;background:#fff;transform-origin:0 0}
`

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface BuildOptions {
  source: string
  out: string
  /** The git ref the theme is read from. */
  ref?: string
  site?: string
}

export async function buildMockup(options: BuildOptions) {
  const { source, out, ref = 'origin/main', site = 'berghald' } = options
  const text = readFileSync(source, 'utf8')
  const parsed = parseSource(text)
  const from = dirname(source)

  const classes = [...text.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
  const candidates = [
    ...text.split(/[\s"'`<>=]+/),
    // Arbitrary variants hold characters split on above.
    ...classes.flatMap((match) => (match[1] ?? match[2] ?? '').split(/\s+/)),
    // A theme variable that only the mock-up uses is otherwise left out of the CSS.
    ...(text.match(/--[\w-]+/g) ?? []),
  ]
  const css = await compileTheme({ ref, site, candidates })
  const missing = undefinedTokens(css, text)
  if (missing.length > 0) {
    throw new Error(`Used by the theme at ${ref} but never defined: ${missing.join(', ')}`)
  }
  const revParse = (...args: string[]) =>
    execFileSync('git', ['rev-parse', ...args], { cwd: repoRoot, encoding: 'utf8' }).trim()
  const commit = revParse('--short', ref)
  // A ref that is a sha, long or short, would print the commit twice.
  const theme = revParse(ref).startsWith(ref.toLowerCase()) ? commit : `${ref} at ${commit}`

  const data = {
    css,
    styles: inlineAssets(parsed.styles, from),
    script: parsed.script,
    states: parsed.states.map((state) => ({ ...state, html: inlineAssets(state.html, from) })),
  }
  const shell = readFileSync(join(import.meta.dirname, 'browser/shell.js'), 'utf8')
  const buttons = ['laptop', 'tablet', 'phone']
    .map((name) => `<button type="button" data-frame="${name}">${name}</button>`)
    .join(' ')
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(
    out,
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(parsed.title)}</title>
<style>${SHELL_CSS}</style>
</head>
<body>
<header>
<select id="state" aria-label="State"></select>
<span>${buttons}</span>
<label><input type="checkbox" id="motion"> Reduced motion</label>
<small>theme: ${escape(theme)}</small>
<p id="label"></p>
</header>
<main><div id="stage"><iframe id="frame" title="Mock-up"></iframe></div></main>
<script type="application/json" id="mockup-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>${shell}</script>
</body>
</html>
`,
  )
  const clashes = siteClasses({ ref, site }, [
    ...usedClasses(parsed),
    // A class the mock-up styles itself still gets the site's rules on top.
    ...classSelectors(parsed.styles),
  ])
  return { states: parsed.states.length, commit, clashes }
}
