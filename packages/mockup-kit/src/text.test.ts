import { describe, expect, it } from 'vitest'

import { diffLines, findPrivate, redact } from './text'

describe('diffLines', () => {
  it('lists lost and gained lines, ignoring spacing', () => {
    expect(diffLines('a\nb\nc', 'a\n\n  c  \nd')).toEqual(['- b', '+ d'])
    expect(diffLines('a\nb', 'a\nb')).toEqual([])
  })
})

describe('findPrivate', () => {
  const list = 'Invented Client ehf\n\n  123456-7890  \n'

  it('gives the line and the list entry, ignoring case, never the string', () => {
    expect(findPrivate(list, 'ok\nfor invented client EHF\nkt. 123456-7890')).toEqual([
      { line: 2, entry: 1 },
      { line: 3, entry: 3 },
    ])
  })

  it.each([
    ['https://example.com/Invented%20Client.png', 'https://example.com/[private].png'],
    ['https://example.com/?who=invented+client', 'https://example.com/?who=[private]'],
    ['/%C3%9Eing%20ehf/100%', '/[private]/100%'],
    ['wss://xn--ing-ooa.example/', 'wss://[private].example/'],
    ['/?family=Invented%2520Client', '/?family=[private]'],
    ['/%2525C3%25259Eing%252520ehf', '/[private]'],
  ])('finds and redacts a string written as in a URL: %s', (url, printed) => {
    const names = 'Invented Client\nÞing ehf\nþing\n'
    expect(findPrivate(names, url)).not.toEqual([])
    expect(redact(names, url)).toBe(printed)
  })

  it('finds a listed string that itself holds a percent escape', () => {
    expect(findPrivate('a%20b', 'see a%20b')).toEqual([{ line: 1, entry: 1 }])
    expect(redact('a%20b', 'see a%20b')).toBe('see [private]')
  })

  it('skips inlined files, where letters match by chance', () => {
    expect(findPrivate('abcd', 'url(data:font/woff2;base64,xxabcdxx)')).toEqual([])
  })
})
