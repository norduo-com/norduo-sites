import { and, asc, eq, isNull, sql } from 'drizzle-orm'

import { appendAuditIf, appendNextInvoice, notInvoiced } from '../db/append'
import { charges, invoiceCounter, invoices } from '../db/schema'
import { type Job, log, step } from './context'

/*
 * Phase 3: an invoice for every charge that succeeded and has none, whether this job took the
 * money or the card page did. The number and the invoice are written in one batch, which is a
 * transaction, so the series has no gaps.
 */

const uninvoiced = (job: Job) =>
  job.db
    .select({ charge: charges })
    .from(charges)
    .leftJoin(invoices, and(eq(invoices.chargeId, charges.id), eq(invoices.kind, 'invoice')))
    .where(and(eq(charges.status, 'succeeded'), isNull(invoices.id)))
    .orderBy(asc(charges.paidAt), asc(charges.id))

/** False when another run had written the invoice already. */
async function issue(job: Job, charge: typeof charges.$inferSelect): Promise<boolean> {
  const at = job.now().toISOString()
  const [, , , written] = await job.db.batch([
    job.db.insert(invoiceCounter).values({ id: 1, lastNumber: 0 }).onConflictDoNothing(),
    job.db
      .update(invoiceCounter)
      .set({ lastNumber: sql`${invoiceCounter.lastNumber} + 1` })
      .where(and(eq(invoiceCounter.id, 1), notInvoiced(charge.id))),
    // Before the invoice is written, so it is recorded once however many runs get here.
    appendAuditIf(
      job.db,
      {
        clientId: charge.clientId,
        actor: 'system',
        action: 'invoice.issued',
        detail: { charge: charge.id },
        createdAt: at,
      },
      notInvoiced(charge.id),
    ),
    appendNextInvoice(job.db, {
      clientId: charge.clientId,
      chargeId: charge.id,
      issuedOn: job.day,
      periodStart: charge.periodStart,
      periodEnd: charge.periodEnd,
      amountOre: charge.amountOre,
      lines: charge.lines,
      // Nothing was taken for a total of 0, so it names no order of the provider's.
      providerOrderId: charge.amountOre === 0 ? null : charge.providerOrderId,
      iskRate: charge.iskRate,
      createdAt: at,
    }),
  ])
  return written.meta.changes === 1
}

export async function issueInvoices(job: Job, dryRun: boolean) {
  for (const { charge } of await uninvoiced(job)) {
    if (dryRun) {
      log('would invoice', { charge: charge.id })
      continue
    }
    await step(job, { phase: 'invoice', charge: charge.id }, async () => {
      if (await issue(job, charge)) job.summary.invoiced += 1
    })
  }
}
