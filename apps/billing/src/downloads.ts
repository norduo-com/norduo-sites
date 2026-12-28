import { and, asc, eq } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { emailsSent, invoices } from './db/schema'
import { invoiceData } from './documents/data'
import { invoicePdf } from './documents/pdf'
import { sellerFrom } from './documents/seller'
import { invoiceKey, storedPdf } from './documents/store'
import { t } from './documents/text'
import type { Env } from './env'
import { receiptKey } from './job/send'
import { invoiceNumber } from './view'
import { type ZipFile, zipStream } from './zip'

/*
 * A client's invoices as files. Every lookup is by the client the signed-in user belongs to:
 * the number series is shared by all clients, and so is the bucket, so a number or a key alone
 * must never be enough.
 */

type Invoice = typeof invoices.$inferSelect

const NUMBER = /^\d{4}-(\d{4,})$/

/** A file to save, which no cache on the way may keep. */
const fileHeaders = (type: string, name: string) => ({
  'content-type': type,
  'content-disposition': `attachment; filename="${name}"`,
  'cache-control': 'private, no-store',
})

const pdfName = (number: string) => t('email.pdf.name', { number })

/** Whether the job has turned to the invoice's receipt, which it does only with the PDF stored. */
async function receiptBegun(db: DrizzleD1Database, number: string) {
  const [row] = await db
    .select({ key: emailsSent.key })
    .from(emailsSent)
    .where(eq(emailsSent.key, receiptKey(number)))
  return Boolean(row)
}

/**
 * The invoice's PDF in R2. The daily job stores it just after it writes the invoice; until it
 * turns to the receipt, a missing one is built and stored the same way, once. Never after that:
 * a PDF that was stored and is gone must not be replaced by one made from today's details, in a
 * bucket that keeps it for years. Null when there is none to be had: also for a credit note,
 * which has no document yet, and without `SELLER`.
 */
async function pdfObject(
  env: Env,
  bucket: R2Bucket,
  db: DrizzleD1Database,
  invoice: Invoice,
): Promise<R2ObjectBody | null> {
  const number = invoiceNumber(invoice.issuedOn, invoice.number)
  const stored = await bucket.get(invoiceKey(number))
  if (stored) return stored
  if (await receiptBegun(db, number)) {
    console.error('invoice pdf lost', number)
    return null
  }
  const seller = sellerFrom(env.SELLER)
  const data = seller && (await invoiceData(db, invoice.id))
  if (!seller || !data) return null
  await storedPdf(bucket, number, () => invoicePdf(data, seller))
  return bucket.get(invoiceKey(number))
}

/** The PDF of the client's invoice `number` ("2027-0001"), or null: also for another's. */
export async function pdfDownload(
  env: Env,
  db: DrizzleD1Database,
  clientId: number,
  number: string,
): Promise<Response | null> {
  const running = NUMBER.exec(number)?.[1]
  if (!env.INVOICES || !running) return null
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), eq(invoices.number, Number(running))))
  // The year in the address has to be the invoice's own.
  if (!invoice || invoiceNumber(invoice.issuedOn, invoice.number) !== number) return null
  const pdf = await pdfObject(env, env.INVOICES, db, invoice)
  if (!pdf) return null
  return new Response(pdf.body, {
    headers: {
      ...fileHeaders('application/pdf', pdfName(number)),
      'content-length': String(pdf.size),
    },
  })
}

const noPdf = (number: string) => new Error(`invoice ${number} has no PDF`)

/**
 * Stores any PDF not there yet, before the first byte of a ZIP goes: once it has started it can
 * only be broken off, not answered with an error.
 */
async function storeMissing(env: Env, bucket: R2Bucket, db: DrizzleD1Database, rows: Invoice[]) {
  for (const invoice of rows.filter((row) => row.kind === 'invoice')) {
    const number = invoiceNumber(invoice.issuedOn, invoice.number)
    if (await bucket.head(invoiceKey(number))) continue
    const pdf = await pdfObject(env, bucket, db, invoice)
    if (!pdf) throw noPdf(number)
    await pdf.body.cancel()
  }
}

async function* files(bucket: R2Bucket, rows: Invoice[]): AsyncGenerator<ZipFile> {
  for (const invoice of rows) {
    const number = invoiceNumber(invoice.issuedOn, invoice.number)
    const pdf = await bucket.get(invoiceKey(number))
    if (pdf) yield { name: pdfName(number), day: invoice.issuedOn, body: pdf.body }
    // A credit note has no document yet; an invoice must never be left out quietly.
    else if (invoice.kind === 'invoice') throw noPdf(number)
  }
}

/** All of the client's PDFs in one ZIP, read from R2 as it is downloaded. Null if none. */
export async function zipDownload(
  env: Env,
  db: DrizzleD1Database,
  clientId: number,
): Promise<Response | null> {
  if (!env.INVOICES) return null
  const rows = await db
    .select()
    .from(invoices)
    .where(eq(invoices.clientId, clientId))
    .orderBy(asc(invoices.number))
  if (!rows.some((row) => row.kind === 'invoice')) return null
  await storeMissing(env, env.INVOICES, db, rows)
  return new Response(zipStream(files(env.INVOICES, rows)), {
    headers: fileHeaders('application/zip', t('zip.name')),
  })
}
