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

export const appendConsent = (db: Db, row: typeof consents.$inferInsert) =>
  db.insert(consents).values(row)

export const appendAudit = (db: Db, row: typeof auditLog.$inferInsert) =>
  db.insert(auditLog).values(row)
