import type { AmountLine, PlanMonths } from '@norduo/cms/subscription'
import { and, eq } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { inCopenhagen } from '../dates'
import { charges, clients, invoices, paymentMethods, subscriptions } from '../db/schema'
import { asPlan, invoiceNumber, subscriptionView } from '../view'

/** Everything the invoice PDF and the receipt say about one invoice. */
export interface InvoiceData {
  /** "2027-0001". */
  number: string
  issuedOn: string
  periodStart: string
  /** The day the next period starts. */
  periodEnd: string
  planMonths: PlanMonths
  lines: AmountLine[]
  total: number
  iskRate: number | null
  /** The provider's order id; null when nothing was taken. */
  orderId: string | null
  paidOn: string
  card: { brand: string; last4: string } | null
  client: {
    name: string
    contactName: string | null
    address: string | null
    country: string | null
    kennitala: string | null
    vskNumber: string | null
    email: string
    domain: string | null
  }
  /** The payment after this one, if one is scheduled. */
  next: {
    date: string
    total: number
    /** The card it is charged to when that is not the one that paid this, so it is named. */
    otherCard: { brand: string; last4: string } | null
  } | null
}

export async function invoiceData(
  db: DrizzleD1Database,
  invoiceId: number,
): Promise<InvoiceData | null> {
  const [row] = await db
    .select({ invoice: invoices, charge: charges, client: clients, subscription: subscriptions })
    .from(invoices)
    .innerJoin(charges, eq(charges.id, invoices.chargeId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .innerJoin(subscriptions, eq(subscriptions.clientId, invoices.clientId))
    .where(and(eq(invoices.id, invoiceId), eq(invoices.kind, 'invoice')))
  if (!row) return null
  const { invoice, charge, client, subscription } = row

  const [card] = charge.paymentMethodId
    ? await db.select().from(paymentMethods).where(eq(paymentMethods.id, charge.paymentMethodId))
    : []
  // The same next payment Áskrift shows; none while paused, cancelled or without a card.
  const view = await subscriptionView(db, client, subscription)
  const next = view.state === 'active' && view.payment ? view.payment : null
  // The primary is asked first, whichever card paid this one.
  const [primary] = view.cards
  const otherCard =
    primary && primary.id !== charge.paymentMethodId
      ? { brand: primary.brand, last4: primary.last4 }
      : null

  return {
    number: invoiceNumber(invoice.issuedOn, invoice.number),
    issuedOn: invoice.issuedOn,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    planMonths: asPlan(charge.planMonths),
    lines: invoice.lines,
    total: invoice.amountOre,
    iskRate: invoice.iskRate,
    orderId: invoice.providerOrderId,
    paidOn: inCopenhagen(new Date(charge.paidAt ?? invoice.createdAt)).day,
    card: card ? { brand: card.brand, last4: card.last4 } : null,
    client: {
      name: client.name,
      contactName: client.contactName,
      address: client.address,
      country: client.country,
      kennitala: client.kennitala,
      vskNumber: client.vskNumber,
      email: client.billingEmail,
      domain: client.domain,
    },
    next: next ? { date: next.date, total: next.total, otherCard } : null,
  }
}
