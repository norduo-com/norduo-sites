/** A project's work period as stored: `yyyy-mm` for the first and the last month. */
export interface WorkPeriod {
  from: string
  to: string
}

/** `yyyy-mm` as numbers; nothing for anything else, e.g. a period stored before #189. */
const parse = (value: unknown) => {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})$/.exec(value) : null
  return match ? { year: Number(match[1]), month: Number(match[2]) } : undefined
}

/** The year the work ended, for search engines. */
export function periodYear(period: WorkPeriod | undefined): number | undefined {
  return parse(period?.to)?.year
}

/**
 * The period for a visitor: "maí – ágúst 2025" within a year, "nóvember 2024 – febrúar 2025"
 * over new year, and just "maí 2025" for a single month. Month names come from the site's own
 * texts (the Worker's Intl has no Icelandic). A period that isn't stored as `yyyy-mm` (not yet
 * rewritten by the content script) gives nothing, so the page leaves it out.
 */
export function periodText(
  period: WorkPeriod,
  monthName: (month: number) => string,
): string | undefined {
  const from = parse(period.from)
  const to = parse(period.to)
  if (!from || !to) return undefined
  if (from.year === to.year && from.month === to.month) {
    return `${monthName(from.month)} ${String(from.year)}`
  }
  if (from.year === to.year) {
    return `${monthName(from.month)} – ${monthName(to.month)} ${String(to.year)}`
  }
  return `${monthName(from.month)} ${String(from.year)} – ${monthName(to.month)} ${String(to.year)}`
}
