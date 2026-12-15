/*
 * Dates as Icelandic writes them, from the admin's own wording. Not Intl: many browsers,
 * Chrome among them, ship without Icelandic date data and answer in English.
 */

type Translate = (
  key: string,
  values: { day?: number; month?: string; year?: number; time?: string },
) => string

const two = (n: number) => String(n).padStart(2, '0')

function partsOf(t: Translate, at: Date) {
  return {
    day: at.getDate(),
    month: t(`months.${String(at.getMonth() + 1)}`, {}),
    year: at.getFullYear(),
  }
}

/** "13. desember 2026", in the browser's time zone. */
export const formatDay = (t: Translate, time: number) => t('date.day', partsOf(t, new Date(time)))

/** "13. desember kl. 08:30", in the browser's time zone. */
export function formatMoment(t: Translate, time: number) {
  const at = new Date(time)
  return t('date.moment', {
    ...partsOf(t, at),
    time: `${two(at.getHours())}:${two(at.getMinutes())}`,
  })
}
