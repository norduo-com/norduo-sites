import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { buildMockup } from './build'
import { inlineAssets } from './theme'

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
