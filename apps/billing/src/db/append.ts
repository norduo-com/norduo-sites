import { type SQL, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { auditLog, consents, invoices } from './schema'

/*
 * The only writes to the append-only tables: each inserts, none updates or deletes, and no
 * other module may name these tables in a write (append.test.ts). A mistake in an invoice is
 * put right with a credit note, which is another row. Each returns the statement unrun, so it
 * can join a batch.
 */

type Db = DrizzleD1Database

export const appendInvoice = (db: Db, row: typeof invoices.$inferInsert) =>
  db.insert(invoices).values(row)

/** A charge without an invoice yet: the condition on taking a number for it. */
export const notInvoiced = (chargeId: string) =>
  sql`not exists (select 1 from invoices where charge_id = ${chargeId} and kind = 'invoice')`

/**
 * The invoice of a charge, numbered with what `invoice_counter` holds now. It writes nothing if
 * the charge has one. In one batch with the counter's increment, which has the same condition,
 * so a number is taken only by the invoice that is written.
 *
 * An `insert … select` takes the values in the order of the table's columns in the schema.
 */
export const appendNextInvoice = (
  db: Db,
  row: Omit<typeof invoices.$inferInsert, 'id' | 'number' | 'kind'> & { chargeId: string },
) =>
  db.insert(invoices).select(sql`
    select null, last_number, ${row.clientId}, ${row.chargeId}, 'invoice', null,
      ${row.issuedOn}, ${row.periodStart}, ${row.periodEnd}, ${row.amountOre},
      ${JSON.stringify(row.lines)}, ${row.providerOrderId ?? null}, ${row.iskRate ?? null},
      ${row.createdAt}
    from invoice_counter where id = 1 and ${notInvoiced(row.chargeId)}
  `)

/** `paymentMethodId` may be a subquery, so the card and its consent can go in one batch. */
export const appendConsent = (
  db: Db,
  row: Omit<typeof consents.$inferInsert, 'paymentMethodId'> & { paymentMethodId: number | SQL },
) => db.insert(consents).values(row)

export const appendAudit = (db: Db, row: typeof auditLog.$inferInsert) =>
  db.insert(auditLog).values(row)

/** The entry, only while `when` holds: two runs of one job record one thing once. */
export const appendAuditIf = (
  db: Db,
  row: Required<
    Pick<typeof auditLog.$inferInsert, 'clientId' | 'actor' | 'action' | 'detail' | 'createdAt'>
  >,
  when: SQL,
) =>
  db.insert(auditLog).select(sql`
    select null, ${row.clientId}, ${row.actor}, ${row.action}, ${JSON.stringify(row.detail)},
      ${row.createdAt}
    where ${when}
  `)

/**
 * The consent, only while `when` holds. An `insert … select` takes the values in the order of
 * the table's columns in the schema.
 */
export const appendConsentIf = (
  db: Db,
  row: Omit<typeof consents.$inferInsert, 'id' | 'paymentMethodId'> & { paymentMethodId: SQL },
  when: SQL,
) =>
  db.insert(consents).select(sql`
    select null, ${row.clientId}, ${row.paymentMethodId}, ${row.termsVersion}, ${row.textHash},
      ${row.userEmail}, ${row.ip ?? null}, ${row.createdAt}
    where ${when}
  `)
