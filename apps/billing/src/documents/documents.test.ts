import { PDFDocument } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'

import { testSeller } from '../test/job'
import { Canvas } from './canvas'
import type { InvoiceData } from './data'
import { dkkExact, kronur, periodText, wholeMonth } from './format'
import { invoicePdf } from './pdf'
import { receipt, receiptEmail } from './receipt'
import { sellerFrom } from './seller'

const data: InvoiceData = {
  number: '2027-0001',
  issuedOn: '2027-04-01',
  periodStart: '2027-04-01',
  periodEnd: '2027-05-01',
  planMonths: 1,
  lines: [{ kind: 'plan', months: 1, from: '2027-04-01', amount: 123_400 }],
  total: 123_400,
  iskRate: 19.5,
  orderId: '00000000-0000-4000-8000-000000000001',
  paidOn: '2027-04-01',
  card: { brand: 'Visa', last4: '4242' },
  client: {
    name: 'Dæmi ehf.',
    contactName: 'Sýnis Prófsson',
    address: 'Prufugata 7',
    country: 'Ísland',
    kennitala: '000000-0000',
    vskNumber: null,
    email: 'bokhald@example.com',
    domain: 'daemi.example',
  },
  next: { date: '2027-05-01', total: 123_400, otherCard: null },
}

/** As little as an invoice can have: nothing paid, no card, no site and no next payment. */
const bare: InvoiceData = {
  ...data,
  total: 0,
  iskRate: null,
  orderId: null,
  card: null,
  client: {
    ...data.client,
    contactName: null,
    address: null,
    country: null,
    kennitala: null,
    domain: null,
  },
  next: null,
}

describe('money and periods', () => {
  it('are written from whole øre', () => {
    expect(dkkExact(123_400)).toBe('1.234,00 DKK')
    expect(dkkExact(-5)).toBe('−0,05 DKK')
    expect(dkkExact(0)).toBe('0,00 DKK')
    expect(kronur(123_400, 19.5)).toBe('24.063 kr.')
  })

  it('end the day before the next period starts', () => {
    expect(periodText('2027-04-01', '2027-05-01')).toBe('1.–30. apr. 2027')
    expect(periodText('2028-02-01', '2028-03-01')).toBe('1.–29. feb. 2028')
    expect(periodText('2027-12-15', '2028-01-15')).toContain('2027 – ')
    expect(wholeMonth('2027-04-01', '2027-05-01')).toBe('apríl')
    expect(wholeMonth('2027-04-15', '2027-05-15')).toBeNull()
  })
})

describe('the receipt', () => {
  it('names the amount, the site and the number', () => {
    const { subject, html, text } = receipt(data, testSeller, { test: false })
    expect(subject).toBe('Reikningur 2027-0001: 1.234 DKK fyrir hýsingu og viðhald daemi.example')
    expect(text).toContain('Takk fyrir, Sýnis.')
    expect(text).toContain('á daemi.example í apríl')
    // "Sækja reikning" asks Áskrift for this invoice; "Opna Vefstjórn" only opens it.
    const askrift = 'https://daemi.example/vefstjorn/subscription'
    expect(html).toContain(`href="${askrift}?invoice=2027-0001"`)
    expect(html).toContain(`href="${askrift}"`)
    expect(text).toContain(`Sækja reikning: ${askrift}?invoice=2027-0001`)
    expect(text).toContain(`Opna Vefstjórn: ${askrift}`)
    expect(html).not.toContain('{')
    expect(`${subject}${text}`).not.toContain('{')
  })

  it('is marked a test when no real money moved', () => {
    expect(receipt(data, testSeller, { test: true }).subject).toMatch(/^\[PRÓFUN\] /)
  })

  it('leaves out what it does not know, and says nothing was charged', () => {
    const { html, text } = receipt(bare, testSeller, { test: false })
    expect(text).toContain('Takk fyrir.')
    expect(text).toContain('Ekkert þarf að greiða')
    expect(html).not.toContain('https://')
    expect(html).not.toContain('Visa')
    expect(text).not.toContain('undefined')
  })

  it('escapes what a client typed', () => {
    const named = { ...data, client: { ...data.client, contactName: '<script> x' } }
    expect(receipt(named, testSeller, { test: false }).html).not.toContain('<script>')
  })

  it('carries the PDF and the pictures it shows', () => {
    const email = receiptEmail(data, testSeller, new Uint8Array([1]), { test: false })
    expect(email.attachments[0]).toMatchObject({
      filename: 'reikningur-2027-0001.pdf',
      type: 'application/pdf',
      disposition: 'attachment',
    })
    expect(email.attachments.slice(1).map((a) => a.contentId)).toEqual([
      'logo',
      'check',
      'calendar',
      'download',
    ])
    const without = receiptEmail(bare, testSeller, new Uint8Array([1]), { test: false })
    expect(without.attachments.slice(1).map((a) => a.contentId)).toEqual(['logo', 'check'])
  })
})

describe('the invoice PDF', () => {
  const pages = async (invoice: InvoiceData) =>
    (await PDFDocument.load(await invoicePdf(invoice, testSeller))).getPageCount()

  it('is one A4 page, with or without the things it may lack', async () => {
    expect(await pages(data)).toBe(1)
    expect(await pages(bare)).toBe(1)
  })

  it('names the next payment’s card when it is not the one that paid', async () => {
    const written = vi.spyOn(Canvas.prototype, 'text')
    const words = async (invoice: InvoiceData) => {
      written.mockClear()
      await invoicePdf(invoice, testSeller)
      return written.mock.calls.map(([text]) => text)
    }
    const next = { date: '2027-05-01', total: 123_400 }
    const otherCard = { brand: 'Mastercard', last4: '1111' }

    expect(await words(data)).toContain('1.234,00 DKK af sama korti')
    // A backup paid, and so did nobody's on a free invoice: the primary is named.
    for (const invoice of [data, { ...data, total: 0, card: null }]) {
      expect(await words({ ...invoice, next: { ...next, otherCard } })).toContain(
        '1.234,00 DKK af Mastercard •••• 1111',
      )
    }
    written.mockRestore()
  })

  it('takes a second page rather than print over its footer', async () => {
    const lines = Array.from({ length: 9 }, (_, i) => ({
      kind: 'discount' as const,
      id: i + 1,
      label: `Prufuafsláttur ${String(i + 1)}`,
      amount: -100,
    }))
    expect(await pages({ ...data, lines: [...data.lines, ...lines] })).toBe(2)
  })
})

describe('the seller', () => {
  it('is read from JSON, or is nothing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(sellerFrom(JSON.stringify(testSeller))).toEqual(testSeller)
    expect(sellerFrom(undefined)).toBeNull()
    expect(sellerFrom('{"name":"x"}')).toBeNull()
    expect(sellerFrom('not json')).toBeNull()
    vi.restoreAllMocks()
  })
})
