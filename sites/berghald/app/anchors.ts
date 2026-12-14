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

/**
 * `anchorOf` that never gives two headings the same id: a repeat gets "-2", "-3"... Make one per
 * page and use it for every block, so the ids are unique across the whole page.
 */
export function uniqueAnchors(): (heading: string) => string {
  const used = new Set<string>()
  return (heading) => {
    const base = anchorOf(heading)
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${String(n)}`
    used.add(id)
    return id
  }
}
