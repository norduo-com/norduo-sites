import { i18nFor } from './i18n'
import { clean, type OpeningRow, openingRows } from './structured-data'

/*
 * /llms.txt (https://llmstxt.org): a Markdown summary for AI assistants. A title, a quoted
 * summary, then sections of links with a note each. Berghald's has Icelandic first and English
 * second; the fixed words come from the `llms` keys of the `site` texts, the rest from D1.
 */

export interface LlmsLink {
  label?: string | undefined
  url: string
  note?: string | undefined
}

export interface LlmsLocale {
  locale: string
  services: readonly LlmsLink[]
  projects: readonly LlmsLink[]
  pages: readonly LlmsLink[]
  contact: {
    phone?: string | undefined
    email?: string | undefined
    area?: string | undefined
    hours?: readonly OpeningRow[] | undefined
    /** The quote form's address, when the home page has one. */
    quoteUrl?: string | undefined
  }
}

/** A Markdown link with the text on one line; a link with no label or no URL is left out. */
function bullet({ label, url, note }: LlmsLink): string[] {
  const text = clean(label)?.replace(/[[\]]/g, '\\$&')
  if (!text || !url) return []
  const description = clean(note)
  return [`- [${text}](${url})${description ? `: ${description}` : ''}`]
}

function section(heading: string, lines: readonly string[]): string[] {
  return lines.length > 0 ? [`## ${heading}`, '', ...lines, ''] : []
}

/** "mán, þri: 08:00–16:00", one line per row. */
function hoursLines(rows: readonly OpeningRow[], locale: string): string[] {
  const i18n = i18nFor(locale)
  return openingRows(rows).map(
    (r) => `${r.days.map((d) => i18n.t(`llms.days.${d}`)).join(', ')}: ${r.opens}–${r.closes}`,
  )
}

function contactLines(c: LlmsLocale['contact'], locale: string): string[] {
  const i18n = i18nFor(locale)
  const fact = (key: string, value: string | undefined) => {
    const text = clean(value)
    return text ? [`- ${i18n.t(`llms.${key}`)}: ${text}`] : []
  }
  const reachable = clean(c.phone) ?? clean(c.email)
  return [
    ...(c.quoteUrl
      ? [`- ${i18n.t('llms.quote', { url: c.quoteUrl })}`]
      : reachable
        ? [`- ${i18n.t('llms.quoteByContact')}`]
        : []),
    ...fact('phone', c.phone),
    ...fact('email', c.email),
    ...fact('area', c.area),
    ...hours(c.hours ?? [], locale),
  ]
}

/** One row on the bullet's own line; several as a nested list, so no row runs into the next. */
function hours(rows: readonly OpeningRow[], locale: string): string[] {
  const lines = hoursLines(rows, locale)
  if (lines.length === 0) return []
  const label = `- ${i18nFor(locale).t('llms.hours')}:`
  const [only] = lines
  return lines.length === 1 && only
    ? [`${label} ${only}`]
    : [label, ...lines.map((l) => `  - ${l}`)]
}

/** The whole file: one block per locale, in the order given. */
export function llmsText(input: {
  name: string
  /** One line per locale, in the same order as `locales`. */
  summaries: readonly (string | null | undefined)[]
  locales: readonly LlmsLocale[]
}): string {
  const summaries = input.summaries.flatMap((s) => clean(s) ?? [])
  return [
    `# ${clean(input.name) ?? ''}`,
    '',
    ...summaries.flatMap((s, n) => (n === 0 ? [`> ${s}`] : ['>', `> ${s}`])),
    ...(summaries.length > 0 ? [''] : []),
    ...input.locales.flatMap((l) => {
      const i18n = i18nFor(l.locale)
      return [
        ...section(i18n.t('llms.services'), l.services.flatMap(bullet)),
        ...section(i18n.t('llms.projects'), l.projects.flatMap(bullet)),
        ...section(i18n.t('llms.pages'), l.pages.flatMap(bullet)),
        ...section(i18n.t('llms.contact'), contactLines(l.contact, l.locale)),
      ]
    }),
  ]
    .join('\n')
    .replace(/\n+$/, '\n')
}
