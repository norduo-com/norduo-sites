const FOLD: Record<string, string> = { þ: 'th', ð: 'd', æ: 'ae', ö: 'o' }

/**
 * The `id` a heading gets so a contents list can link to it: lower case, Icelandic letters
 * folded to ASCII ("Hversu lengi geymum við upplýsingarnar?" → "hversu-lengi-geymum-vid-upplysingarnar").
 */
export function anchorOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[þðæö]/g, (c) => FOLD[c] ?? c)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
