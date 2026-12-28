import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'

import { emailsSent, invoices } from '../db/schema'
import { invoiceData } from '../documents/data'
import { invoicePdf } from '../documents/pdf'
import { receiptEmail } from '../documents/receipt'
import { storedPdf } from '../documents/store'
import { sendOnce } from '../mailer'
import { invoiceNumber } from '../view'
import { type Job, type LiveJob, log, step } from './context'

/*
 * Phases 4 and 5: the PDF of every invoice that hasn't been sent, then the receipt that carries
 * it. An invoice is done once its receipt is marked sent.
 */

export const receiptKey = (number: string) => `receipt:${number}`

const unsent = (job: Job) =>
  job.db
    .select({
      id: invoices.id,
      clientId: invoices.clientId,
      number: invoices.number,
      issuedOn: invoices.issuedOn,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.kind, 'invoice'),
        isNotNull(invoices.chargeId),
        sql`not exists (select 1 from ${emailsSent}
          where ${emailsSent.clientId} = ${invoices.clientId}
            and ${emailsSent.kind} = 'receipt'
            and ${emailsSent.sentAt} is not null
            and ${emailsSent.key} = 'receipt:' || substr(${invoices.issuedOn}, 1, 4) || '-' || printf('%04d', ${invoices.number}))`,
      ),
    )
    .orderBy(asc(invoices.number))

async function send(job: LiveJob, id: number, clientId: number, number: string) {
  const data = await invoiceData(job.db, id)
  if (!data) throw new Error(`invoice ${number} has no data`)
  const pdf = await storedPdf(job.bucket, number, () => invoicePdf(data, job.seller))
  const result = await sendOnce(
    job.db,
    job.mailer,
    {
      key: receiptKey(number),
      clientId,
      kind: 'receipt',
      email: receiptEmail(data, job.seller, pdf, { test: !job.charges.live }),
    },
    job.now(),
  )
  if (result === 'sent') job.summary.emailed += 1
  // It may have gone: a person has to look (the row in emails_sent has neither time nor error).
  if (result === 'unknown') log('email outcome unknown', { invoice: number })
}

export async function sendReceipts(job: Job, live: LiveJob | null) {
  for (const invoice of await unsent(job)) {
    const number = invoiceNumber(invoice.issuedOn, invoice.number)
    if (!live) {
      log('would send receipt', { invoice: number })
      continue
    }
    await step(job, { phase: 'send', invoice: number }, () =>
      send(live, invoice.id, invoice.clientId, number),
    )
  }
}
