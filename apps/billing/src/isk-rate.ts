import { addDays } from './dates'

/*
 * The Central Bank of Iceland's daily middle rate for the Danish krone (ISK per DKK), from its
 * public time series feed. It is shown as an approximation only, so a missing rate never holds
 * a charge back: every failure answers null.
 */

const FEED = 'https://sedlabanki.is/xmltimeseries/Default.aspx'
/** "Dönsk króna, skráð miðgengi". */
const DKK_MID_SERIES = '4061'
const TIMEOUT_MS = 8_000
/** Far enough back to cover Easter or Christmas, when nothing is published. */
const WINDOW_DAYS = 14

const ENTRY = /<Date>(\d{1,2})\/(\d{1,2})\/(\d{4})[^<]*<\/Date>\s*<Value>([\d.]+)<\/Value>/g

/** The newest rate in the feed that is not after `day`. */
export function rateFrom(xml: string, day: string): number | null {
  const entries = Array.from(xml.matchAll(ENTRY), ([, month = '', date = '', year, value]) => ({
    day: `${year ?? ''}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`,
    rate: Number(value),
  }))
    .filter((e) => e.day <= day && e.rate > 0)
    .sort((a, b) => a.day.localeCompare(b.day))
  return entries.at(-1)?.rate ?? null
}

export async function iskRate(day: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  const query = new URLSearchParams({
    DagsFra: addDays(day, -WINDOW_DAYS),
    DagsTil: day,
    TimeSeriesID: DKK_MID_SERIES,
    Type: 'xml',
  })
  try {
    const response = await fetcher(`${FEED}?${query.toString()}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      console.warn('isk-rate', response.status)
      return null
    }
    const rate = rateFrom(await response.text(), day)
    if (rate === null) console.warn('isk-rate', 'no entry')
    return rate
  } catch (error) {
    console.warn('isk-rate', error instanceof Error ? error.message : String(error))
    return null
  }
}
