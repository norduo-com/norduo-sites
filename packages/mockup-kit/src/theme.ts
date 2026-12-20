import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

import { compile } from 'tailwindcss'

/*
 * The admin's CSS as the site ships it: sites/<site>/app/app.css compiled by Tailwind, with the
 * CMS theme and the tokens read from a git ref (main), so a mock-up never picks up a branch's
 * unmerged look. Fonts and Tailwind itself come from node_modules.
 */
export const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: import.meta.dirname,
  encoding: 'utf8',
}).trim()

const FROM_REF: Record<string, string> = {
  '@norduo/ui/tokens.css': 'packages/ui/src/tokens.css',
  '@norduo/cms/admin/theme.css': 'packages/cms/src/admin/theme.css',
}

export const gitShow = (ref: string, path: string) =>
  execFileSync('git', ['show', `${ref}:${path}`], { cwd: repoRoot, encoding: 'utf8' })

const MIME: Record<string, string> = {
  avif: 'image/avif',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
}

const REFERENCE = /((?<![\w-])(?:src|poster)\s*=\s*|url\(\s*)(?:"([^"]*)"|'([^']*)'|([^"'\s)>]+))/gi

/**
 * Replaces relative `url(…)`, `src` and `poster` references with data URIs, so no file is
 * needed. One that can't be inlined fails the build.
 */
export function inlineAssets(text: string, from: string): string {
  if (/(?<![\w-])srcset\s*=/i.test(text)) throw new Error('srcset is not inlined: use src')
  return text.replace(
    REFERENCE,
    (all, prefix: string, double?: string, single?: string, bare?: string) => {
      const value = double ?? single ?? bare ?? ''
      // Already inline, on the network (the check reports it) or inside the document.
      if (!value || /^(data:|https?:|blob:|about:|\/\/|#|%23|\$\{)/i.test(value)) return all
      const path = value.replace(/[?#].*$/, '')
      const type = MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()]
      if (!type) throw new Error(`Cannot inline ${value}`)
      const data = readFileSync(resolve(from, decodeURI(path))).toString('base64')
      const quote = double !== undefined ? '"' : single !== undefined ? "'" : ''
      return `${prefix}${quote}data:${type};base64,${data}${quote}`
    },
  )
}

export async function compileTheme(options: {
  ref: string
  site: string
  /** Candidate class names; Tailwind ignores the ones that aren't classes. */
  candidates: string[]
}): Promise<string> {
  const { ref, site, candidates } = options
  const siteDir = join(repoRoot, 'sites', site)
  const require = createRequire(join(siteDir, 'package.json'))

  const compiler = await compile(gitShow(ref, `sites/${site}/app/app.css`), {
    base: join(siteDir, 'app'),
    loadStylesheet: (id, base) => {
      const inRef = FROM_REF[id]
      if (inRef) return Promise.resolve({ path: inRef, base, content: gitShow(ref, inRef) })
      const path = id.startsWith('.')
        ? resolve(base, id)
        : require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id)
      // Fontsource lists a woff fallback after each woff2; the browsers here never take it.
      const css = readFileSync(path, 'utf8').replace(
        /,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g,
        '',
      )
      return Promise.resolve({
        path,
        base: dirname(path),
        content: inlineAssets(css, dirname(path)),
      })
    },
  })
  return compiler.build(candidates)
}

// One pattern, so a comment's apostrophe and a string's `/*` don't swallow the rules after them.
const NOT_SELECTORS = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g

/**
 * The class names that hand-written CSS styles: in its selectors, and as its own `@utility`
 * names. Tailwind's built-in utilities are not in it.
 */
export function classSelectors(css: string): Set<string> {
  const names = new Set<string>()
  // A selector is what stands before a `{`; declarations end in `;` or `}`.
  for (const [, prelude = ''] of css.replace(NOT_SELECTORS, ' ').matchAll(/([^{};]*)\{/g)) {
    const utility = /^@utility\s+([\w-]+)/.exec(prelude.trim())?.[1]
    if (utility) names.add(utility)
    if (prelude.trim().startsWith('@')) continue
    for (const [, name = ''] of prelude.matchAll(/\.(-?[_a-z][\w-]*)/gi)) names.add(name)
  }
  return names
}

/**
 * The mock-up's classes that the site's public CSS styles too: its rules apply to the mock-up,
 * which shares the stylesheet. The admin's `vs-` classes are its own.
 */
export function siteClasses(
  { ref, site }: { ref: string; site: string },
  used: string[],
): string[] {
  const styled = classSelectors(gitShow(ref, `sites/${site}/app/app.css`))
  return [...new Set(used)].filter((name) => styled.has(name) && !/^vs(-|$)/.test(name)).sort()
}

/** Colour, spacing and radius tokens that are used but defined nowhere: the theme drifted. */
export function undefinedTokens(css: string, source: string): string[] {
  const all = `${css}\n${source}`
  const used = all.matchAll(/var\(\s*(--(?:color|spacing|radius)-[\w-]+)\s*\)/g)
  return [...new Set([...used].map((match) => match[1] ?? ''))].filter(
    (name) => !new RegExp(`${name}\\s*:`).test(all),
  )
}
