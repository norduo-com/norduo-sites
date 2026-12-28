import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { emails, pdfs } from './examples'
import { outputDir } from './output-dir'

describe('the render script', () => {
  // Without a browser: what would stop it is an email or PDF its sample data no longer fits.
  it.each(Object.entries(emails))('can make the %s email', async (_name, make) => {
    const email = await make()
    expect(email.subject).not.toBe('')
    expect(email.html).toContain('</html>')
    expect(email.html).not.toContain('undefined')
  })

  it.each(Object.entries(pdfs))('can make the %s PDF', async (_name, make) => {
    expect(new TextDecoder().decode((await make()).slice(0, 5))).toBe('%PDF-')
  })

  it('writes to a folder outside the repository, read from where it was typed', () => {
    const out = join(tmpdir(), 'renderings', 'new')
    expect(outputDir(out, import.meta.dirname)).toBe(out)
    expect(outputDir('new', join(tmpdir(), 'renderings'))).toBe(out)
  })

  it.each(['.', 'out', '../../../docs'])('refuses %s in the repository', (named) => {
    expect(() => outputDir(named, import.meta.dirname)).toThrow('in this repository')
  })

  it('asks for a folder', () => {
    expect(() => outputDir(undefined, tmpdir())).toThrow('usage')
  })
})
