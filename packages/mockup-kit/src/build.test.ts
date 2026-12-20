import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { buildMockup } from './build'
import { usedClasses } from './source'
import { classSelectors, inlineAssets } from './theme'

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
})

describe('site classes', () => {
  it('reads class selectors only, past comments, strings and at-rules', () => {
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
      'delta',
      'eps',
      'eta',
      'gamma',
      'zeta',
    ])
  })

  it('reads the classes of the markup and of the script', () => {
    const script = `el.innerHTML = \`<b class="alpha \${on ? 'beta' : ''}">\`
      el.classList.add('gamma', "delta")
      el.className = done ? 'eps' : 'zeta'
      if (el.className === 'compared') el.dataset.class = 'data'`
    const states = [
      { id: 'a', title: 'A', label: 'A', html: `<p class='eta  theta' data-class="no">` },
    ]
    const used = usedClasses({ states, script })
    for (const name of ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta', 'theta']) {
      expect(used).toContain(name)
    }
    for (const name of ['compared', 'data', 'no']) expect(used).not.toContain(name)
  })

  it("names the mock-up's classes that the site styles, and only those", async () => {
    const source = join(dir, 'clash.html')
    writeFileSync(
      source,
      `<style>.opt { color: red }</style>
      <template data-state="a" data-title="A" data-label="My reading">
        <!-- <p class="lead"> -->
        <ol class="vs next"><li class="vs-card mt-2 invented">Hæ</li></ol>
      </template>
      <script>document.querySelector('li').classList.add('btn')</script>`,
    )
    const built = await buildMockup({ source, out: join(dir, 'clash-out.html'), ref: 'HEAD' })
    expect(built.clashes).toEqual(['btn', 'next', 'opt'])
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
