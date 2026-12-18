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
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
}

/** Replaces relative `url(…)` and `src="…"` references with data URIs, so no file is needed. */
export function inlineAssets(text: string, from: string): string {
  return text.replace(
    /(\bsrc=["']|url\(\s*["']?)(?!data:|https?:|\/\/|#)([^"')\s]+\.(gif|jpe?g|png|svg|webp|woff2))/g,
    (_all, prefix: string, path: string, extension: string) => {
      const data = readFileSync(resolve(from, path)).toString('base64')
      return `${prefix}data:${MIME[extension] ?? ''};base64,${data}`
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

/** Colour, spacing and radius tokens that are used but defined nowhere: the theme drifted. */
export function undefinedTokens(css: string, source: string): string[] {
  const used = css.matchAll(/var\(\s*(--(?:color|spacing|radius)-[\w-]+)\s*\)/g)
  const all = `${css}\n${source}`
  return [...new Set([...used].map((match) => match[1] ?? ''))].filter(
    (name) => !new RegExp(`${name}\\s*:`).test(all),
  )
}
