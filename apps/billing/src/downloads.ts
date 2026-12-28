import { and, asc, eq } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { invoices } from './db/schema'
import { invoiceData } from './documents/data'
import { invoicePdf } from './documents/pdf'
import { sellerFrom } from './documents/seller'
import { invoiceKey, storedPdf } from './documents/store'
import { t } from './documents/text'
import type { Env } from './env'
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

/**
 * The invoice's PDF in R2. The daily job stores it just after it writes the invoice; if it is
 * not there, it is built and stored the same way, once. Null when there is none to be had: a
 * credit note has no document yet, and without `SELLER` nothing can be built.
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

async function* files(
  env: Env,
  bucket: R2Bucket,
  db: DrizzleD1Database,
  rows: Invoice[],
): AsyncGenerator<ZipFile> {
  for (const invoice of rows) {
    const number = invoiceNumber(invoice.issuedOn, invoice.number)
    const pdf = await pdfObject(env, bucket, db, invoice)
    if (pdf) yield { name: pdfName(number), day: invoice.issuedOn, body: pdf.body }
    // A credit note has no document yet; an invoice must never be left out quietly.
    else if (invoice.kind === 'invoice') throw new Error(`invoice ${number} has no PDF`)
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
  if (rows.length === 0) return null
  return new Response(zipStream(files(env, env.INVOICES, db, rows)), {
    headers: fileHeaders('application/zip', t('zip.name')),
  })
}
