import { describe, expect, it } from 'vitest'

import { compileTheme, undefinedTokens } from './theme'

describe('compileTheme', () => {
  it('builds the admin CSS with its tokens, fonts and the classes asked for', async () => {
    const css = await compileTheme({ ref: 'HEAD', site: 'berghald', candidates: ['mt-2'] })
    expect(css).toContain('.vs-btn')
    expect(css).toContain('.mt-2')
    expect(css).toContain('--color-vs-ink')
    expect(css).toContain('data:font/woff2;base64,')
    expect(css).not.toMatch(/url\(\s*["']?\.\//)
    expect(undefinedTokens(css, '')).toEqual([])
  })
})

describe('undefinedTokens', () => {
  it('names tokens used without a fallback and defined nowhere', () => {
    const css = `:root{--color-a:red}p{color:var(--color-a);gap:var(--spacing-gone);
      margin:var(--spacing-x, 1px);top:var(--i);left:var(--radius-mine)}`
    expect(undefinedTokens(css, '<style>p{--radius-mine: 2px}</style>')).toEqual(['--spacing-gone'])
  })
})
