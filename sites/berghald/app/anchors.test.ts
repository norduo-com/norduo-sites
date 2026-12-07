import { expect, it } from 'vitest'

import { anchorOf, uniqueAnchors } from './anchors'

it('folds Icelandic headings to ASCII ids', () => {
  expect(anchorOf('Hversu lengi geymum við upplýsingarnar?')).toBe(
    'hversu-lengi-geymum-vid-upplysingarnar',
  )
  expect(anchorOf('Þjónusta og Ábyrgðaraðili')).toBe('thjonusta-og-abyrgdaradili')
})

it('suffixes the ids of repeated headings', () => {
  const anchor = uniqueAnchors()
  expect(anchor('Vafrakökur')).toBe('vafrakokur')
  expect(anchor('Vafrakökur')).toBe('vafrakokur-2')
  expect(anchor('Vafrakökur!')).toBe('vafrakokur-3')
})
