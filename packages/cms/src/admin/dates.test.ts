import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'

import { formatDay, formatMoment } from './dates'
import is from './locales/is/vefstjorn.json'

const i18n = createInstance()
await i18n.init({ lng: 'is', resources: { is: { translation: is } } })
const t = (key: string, values: object) => i18n.t(key, { ...values })

// Built in local time, which is what is shown.
const time = new Date(2026, 11, 3, 8, 5).getTime()

describe('dates', () => {
  it('writes a day in Icelandic', () => {
    expect(formatDay(t, time)).toBe('3. desember 2026')
  })

  it('writes a moment with a 24-hour clock', () => {
    expect(formatMoment(t, time)).toBe('3. desember kl. 08:05')
    expect(formatMoment(t, new Date(2026, 0, 31, 23, 59).getTime())).toBe('31. janúar kl. 23:59')
  })
})
