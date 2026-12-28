import type { InvoiceData } from '../src/documents/data'
import { invoicePdf } from '../src/documents/pdf'
import { receiptEmail } from '../src/documents/receipt'
import { failedEmail, type Owed, warningEmail } from '../src/documents/reminder'
import type { Seller } from '../src/documents/seller'
import type { Email } from '../src/mailer'

/*
 * What `render` draws. All of it is invented: the approved designs hold a real client's details,
 * which never come into this repository. A new email is one line in `emails`.
 */

const seller: Seller = {
  name: 'Prófunarþjónustan ApS',
  address: 'Testgade 1, 1000 Teststad',
  cvr: '00000000',
  email: 'hallo@example.com',
  website: 'example.com',
}

const invoice: InvoiceData = {
  number: '2027-0001',
  issuedOn: '2027-03-10',
  periodStart: '2027-03-10',
  periodEnd: '2027-04-10',
  planMonths: 1,
  lines: [
    { kind: 'plan', months: 1, from: '2027-03-10', amount: 24_000 },
    { kind: 'discount', id: 1, label: 'Kynningarafsláttur 10%', amount: -2_400 },
  ],
  total: 21_600,
  iskRate: 19.5,
  orderId: '00000000-0000-4000-8000-000000000001',
  paidOn: '2027-03-10',
  card: { brand: 'Visa', last4: '4242' },
  client: {
    name: 'Dæmisaga ehf.',
    contactName: 'Sýnis Prófsson',
    address: 'Prufugata 7, 101 Reykjavík',
    country: 'Ísland',
    kennitala: '000000-0000',
    vskNumber: null,
    email: 'bokhald@example.com',
    domain: 'daemisaga.example',
  },
  next: { date: '2027-04-10', total: 21_600, otherCard: null },
}

export const pdfs = {
  invoice: () => invoicePdf(invoice, seller),
} satisfies Record<string, () => Promise<Uint8Array>>

const owed: Owed = {
  client: invoice.client,
  amountOre: invoice.total,
  planMonths: 1,
  periodStart: invoice.periodStart,
  periodEnd: invoice.periodEnd,
  card: invoice.card,
  failedSince: '2027-03-10',
  lockOn: '2027-04-10',
}

export const emails = {
  receipt: async () => receiptEmail(invoice, seller, await pdfs.invoice(), { test: false }),
  'payment-failed': () =>
    Promise.resolve(
      failedEmail(owed, 1, ['2027-03-13', '2027-03-17'], seller, {
        test: false,
        day: owed.failedSince,
      }),
    ),
  'final-warning': () =>
    Promise.resolve(
      warningEmail(owed, 2, { amountOre: 43_200, monthly: true }, seller, {
        test: false,
        day: '2027-04-08',
      }),
    ),
} satisfies Record<string, () => Promise<Email>>
