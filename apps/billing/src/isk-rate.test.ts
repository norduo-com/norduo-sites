import { afterEach, describe, expect, it, vi } from 'vitest'

import { iskRate, rateFrom } from './isk-rate'

const entry = (date: string, value: string) =>
  `<Entry><Date>${date} 12:00:00 AM</Date><Value>${value}</Value></Entry>`

const xml = `<TimeSeries><TimeSeriesData>${entry('3/5/2027', '19.100000')}${entry(
  '3/4/2027',
  '18.900000',
)}${entry('3/9/2027', '19.400000')}</TimeSeriesData></TimeSeries>`

const answering = (body: string, status = 200) =>
  (() => Promise.resolve(new Response(body, { status }))) as typeof fetch

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the ISK rate', () => {
  it('is the newest one not after the day, so a weekend has Friday’s', () => {
    expect(rateFrom(xml, '2027-03-07')).toBe(19.1)
    expect(rateFrom(xml, '2027-03-10')).toBe(19.4)
    expect(rateFrom(xml, '2027-03-01')).toBeNull()
  })

  it('asks the Central Bank for the days up to the one wanted', async () => {
    let asked = ''
    await iskRate('2027-03-10', ((url: string) => {
      asked = url
      return Promise.resolve(new Response(xml))
    }) as typeof fetch)
    expect(asked).toContain('TimeSeriesID=4061')
    expect(asked).toContain('DagsFra=2027-02-24&DagsTil=2027-03-10')
  })

  it('is null, never an error, when there is none to be had', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await iskRate('2027-03-10', answering(xml, 503))).toBeNull()
    expect(await iskRate('2027-03-10', answering('<html></html>'))).toBeNull()
    expect(await iskRate('2027-03-10', () => Promise.reject(new Error('offline')))).toBeNull()
  })
})
