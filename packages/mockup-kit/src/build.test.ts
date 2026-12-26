import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { buildMockup } from './build'
import { usedClasses } from './source'
import { classSelectors, gitShow, inlineAssets, repoRoot } from './theme'

const dir = mkdtempSync(join(tmpdir(), 'mockup-build-'))
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})
writeFileSync(join(dir, 'My Logo.SVG'), '<svg/>')

describe('buildMockup', () => {
  it('keeps a theme colour and a variant that only the mock-up uses', async () => {
    const source = join(dir, 'source.html')
    writeFileSync(
      source,
      `<style>p{color:var(--color-fuchsia-500)}</style>
      <template data-state="a" data-title="A" data-label="My reading">
        <p class="data-[on=true]:underline">Hæ</p>
      </template>`,
    )
    await buildMockup({ source, out: join(dir, 'new/out.html'), ref: 'HEAD' })
    const built = readFileSync(join(dir, 'new/out.html'), 'utf8')
    expect(built).toContain('--color-fuchsia-500:')
    expect(built).toContain('data-\\\\[on\\\\=true\\\\]')
  })

  it('names the commit of the theme once when the ref is its sha', async () => {
    const source = join(dir, 'ref.html')
    writeFileSync(source, '<template data-state="a" data-title="A" data-label="A">a</template>')
    const themeLine = async (ref: string) => {
      const out = join(dir, 'ref-out.html')
      const { commit } = await buildMockup({ source, out, ref })
      return { commit, line: /<small>(.*)<\/small>/.exec(readFileSync(out, 'utf8'))?.[1] }
    }
    const { commit, line } = await themeLine('HEAD')
    expect(line).toBe(`theme: HEAD at ${commit}`)
    const full = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).toString().trim()
    for (const sha of [commit, commit.toUpperCase(), full]) {
      expect((await themeLine(sha)).line).toBe(`theme: ${commit}`)
    }
  })
})

describe('site classes', () => {
  it('reads class selectors and utility names, past comments, strings and other at-rules', () => {
    const css = `@import 'tailwindcss';
      @source '../**/*.tsx';
      /* The page's {.commented} rule. */
      @utility boxed { width: 0.5px; }
      @layer components {
        .alpha, ul.beta > .gamma:hover, .delta[data-x='.quoted']::after { margin: .5em }
        .eps { background: url("a.svg{.inside}") ; transition: color 0.2s }
        @media (min-width: 1.5px) { .zeta &.eta { gap: var(--a.b) } }
      }
      @keyframes k { 0.5% { opacity: 0 } }`
    expect([...classSelectors(css)].sort()).toEqual([
      'alpha',
      'beta',
      'boxed',
      'delta',
      'eps',
      'eta',
      'gamma',
      'zeta',
    ])
  })

  const used = (html: string, script = '') =>
    usedClasses({ states: [{ id: 'a', title: 'A', label: 'A', html }], script }).sort()

  it('reads the classes of the markup', () => {
    const html = `<p class='alpha  beta' data-class="no"><p CLASS=gamma><p class="delta">`
    expect(used(html)).toEqual(['alpha', 'beta', 'delta', 'gamma'])
  })

  it.each([
    [`el.classList.add(\n  'alpha',\n  "beta",\n)`, ['alpha', 'beta']],
    [`el.classList.replace('alpha', 'beta')`, ['alpha', 'beta']],
    [`el.classList.toggle('alpha', state === 'no')`, ['alpha']],
    [`el.setAttribute('class', 'alpha beta')`, ['alpha', 'beta']],
    [`h('p', { className: 'alpha' })`, ['alpha']],
    [`el.className = kind === 'no'\n  ? 'alpha'\n  : 'beta'`, ['alpha', 'beta']],
    [`el.className = \`alpha \${done ? 'beta' : ''}\``, ['alpha', 'beta']],
    [`el.innerHTML = \`<b class="alpha \${done ? 'beta' : ''}">\``, ['alpha', 'beta']],
    [`el.innerHTML = '<b class="alpha ' + (done ? 'beta' : '') + '">'`, ['alpha', 'beta']],
    [`el.innerHTML = "<b class=\\"alpha\\">"`, ['alpha']],
    [`if (el.className === 'no') el.dataset.class = 'no'`, []],
  ])('reads the classes a script sets: %s', (script, expected) => {
    expect(used('', script)).toEqual(expected)
  })

  it("names the mock-up's classes that the site styles, and only those", async () => {
    // Whatever the site styles at the time: a renamed class must not fail the kit.
    const styled = [...classSelectors(gitShow('HEAD', 'sites/berghald/app/app.css'))].sort()
    const [inMarkup = '', inStyle = '', inScript = '', commented = ''] = styled
    const source = join(dir, 'clash.html')
    writeFileSync(
      source,
      `<style>.${inStyle} { color: red }</style>
      <template data-state="a" data-title="A" data-label="My reading">
        <!-- <p class="${commented}"> -->
        <ol class="vs ${inMarkup}"><li class="vs-card mt-2 invented">Hæ</li></ol>
      </template>
      <script>document.querySelector('li').classList.add('${inScript}')</script>`,
    )
    const built = await buildMockup({ source, out: join(dir, 'clash-out.html'), ref: 'HEAD' })
    expect(built.clashes).toEqual([inMarkup, inStyle, inScript])
  })
})

describe('inlineAssets', () => {
  const data = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`

  it.each([
    ['<img src="My Logo.SVG">', `<img src="${data}">`],
    ["<video poster='My%20Logo.SVG?v=2'>", `<video poster='${data}'>`],
    ['a{b:url( My.svg#x )}', null],
    ['<img data-src="gone.png"><a href="x.html">', '<img data-src="gone.png"><a href="x.html">'],
    [
      'url("data:image/svg+xml,<svg></svg>") url(#clip)',
      'url("data:image/svg+xml,<svg></svg>") url(#clip)',
    ],
  ])('handles %s', (text, expected) => {
    if (expected === null) expect(() => inlineAssets(text, dir)).toThrow(/ENOENT/)
    else expect(inlineAssets(text, dir)).toBe(expected)
  })

  it('refuses what it cannot inline', () => {
    expect(() => inlineAssets('<img src="a.bmp">', dir)).toThrow(/Cannot inline a\.bmp/)
    expect(() => inlineAssets('<img srcset="a.png 2x">', dir)).toThrow(/srcset/)
  })
})
