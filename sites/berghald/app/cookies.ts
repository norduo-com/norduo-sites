/**
 * The cookies the site sets, for the table on Vafrakökur. Written here, next to the code that
 * sets them, so the table can't drift from them; the texts are in `locales/<locale>/site.json`
 * under `cookies.rows.<id>`. A scan of the live site should confirm the list is complete.
 */
export const COOKIES = [
  { id: 'consent', name: 'berghald_samthykki' },
  { id: 'ga', name: '_ga' },
  { id: 'gaSession', name: '_ga_<ID>' },
] as const
