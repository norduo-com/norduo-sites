import { expect, it } from 'vitest'

import { anchorOf } from './anchors'

it('folds Icelandic headings to ASCII ids', () => {
  expect(anchorOf('Hversu lengi geymum við upplýsingarnar?')).toBe(
    'hversu-lengi-geymum-vid-upplysingarnar',
  )
  expect(anchorOf('Þjónusta og Ábyrgðaraðili')).toBe('thjonusta-og-abyrgdaradili')
})
