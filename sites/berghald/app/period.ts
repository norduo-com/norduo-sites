/** A project's work period as stored: `yyyy-mm` for the first and the last month. */
export interface WorkPeriod {
  from: string
  to: string
}

const parse = (value: string) => {
  const [year = 0, month = 0] = value.split('-').map(Number)
  return { year, month }
}

/** The year the work ended, for search engines. */
export function periodYear(period: WorkPeriod | undefined): number | undefined {
  return period ? parse(period.to).year : undefined
}

/**
 * The period for a visitor: "maí – ágúst 2025" within a year, "nóvember 2024 – febrúar 2025"
 * over new year, and just "maí 2025" for a single month. Month names come from the site's own
 * texts (the Worker's Intl has no Icelandic).
 */
export function periodText(period: WorkPeriod, monthName: (month: number) => string): string {
  const from = parse(period.from)
  const to = parse(period.to)
  if (from.year === to.year && from.month === to.month) {
    return `${monthName(from.month)} ${String(from.year)}`
  }
  if (from.year === to.year) {
    return `${monthName(from.month)} – ${monthName(to.month)} ${String(to.year)}`
  }
  return `${monthName(from.month)} ${String(from.year)} – ${monthName(to.month)} ${String(to.year)}`
}
