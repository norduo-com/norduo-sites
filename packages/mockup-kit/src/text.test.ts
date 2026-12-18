import { describe, expect, it } from 'vitest'

import { diffLines, findPrivate } from './text'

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

  it('skips inlined files, where letters match by chance', () => {
    expect(findPrivate('abcd', 'url(data:font/woff2;base64,xxabcdxx)')).toEqual([])
  })
})
