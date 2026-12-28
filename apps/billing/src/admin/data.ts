/* Reads for the super admin. Every client is in view here, unlike on the routes for a site. */
import { and, asc, count, desc, eq, isNull, like, lt } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { planAmount } from '../amount'
import { addDays, addMonths } from '../dates'
import {
  auditLog,
  charges,
  clients,
  clientUsers,
  consents,
  emailsSent,
  invites,
  invoices,
  otherIncome,
  paymentMethods,
  subscriptions,
} from '../db/schema'
import { dunningSteps } from '../dunning'
import { asPlan, invoiceNumber, priceOn, subscriptionView } from '../view'
import type {
  AttentionItem,
  ClientPage,
  ClientRow,
  ClientStatus,
  LogPage,
  Overview,
} from './contract'

/** Norduo's turnover limit for a year. */
const YEARLY_LIMIT_ORE = 5_000_000
/** How long before its last day the main card shows up as expiring. */
const EXPIRY_WARNING_DAYS = 30
const LOG_PAGE = 20

type Client = typeof clients.$inferSelect
type Subscription = typeof subscriptions.$inferSelect

interface Card {
  brand: string
  last4: string
  expMonth: number
  expYear: number
}

interface User {
  status: 'invited' | 'active'
}

export function clientStatus(
  sub: Subscription,
  { hasCard, pending }: { hasCard: boolean; pending: boolean },
): ClientStatus {
  if (sub.lockedOn) return 'locked'
  if (sub.endedOn) return 'ended'
  if (sub.cancelOn) return 'cancelled'
  if (sub.failedSince) return 'failed'
  if (pending) return 'processing'
  if (!hasCard) return 'noCard'
  if (sub.pausedOn) return 'paused'
  return 'active'
}

/** The lock that follows failed payments falls a month after the first; an earlier one is ours. */
const lockedByHand = (sub: Subscription) =>
  sub.lockedOn !== null &&
  (sub.failedSince === null || sub.lockedOn < addMonths(sub.failedSince, 1))

/** The last day a card can be charged: the end of its expiry month. */
const lastDayOf = ({ expMonth, expYear }: Card) =>
  addDays(addMonths(`${String(expYear)}-${String(expMonth).padStart(2, '0')}-01`, 1), -1)

/** `primary` is the card charged first, if there is one. */
function attentionOf(
  client: Client,
  sub: Subscription,
  primary: Card | undefined,
  users: readonly User[],
  today: string,
): AttentionItem[] {
  if (sub.endedOn) return []
  const who = { clientId: client.id, name: client.name }
  const items: AttentionItem[] = []
  if (sub.lockedOn) {
    items.push({
      ...who,
      kind: 'locked',
      lockedOn: sub.lockedOn,
      failedSince: sub.failedSince,
      byHand: lockedByHand(sub),
    })
  } else if (sub.failedSince) {
    const dunning = dunningSteps(sub.failedSince, sub.failedTries, null)
    items.push({
      ...who,
      kind: 'failed',
      tries: sub.failedTries,
      nextTryOn: dunning.tries.find((t) => t.state === 'next')?.date ?? null,
      lockOn: dunning.lockOn,
    })
  }
  // A cancelled subscription is not charged again, so its cards no longer matter.
  if (sub.cancelOn) return items
  if (!primary) {
    const invited =
      users.some((u) => u.status === 'invited') && !users.some((u) => u.status === 'active')
    items.push({ ...who, kind: 'noCard', invited })
  } else if (lastDayOf(primary) <= addDays(today, EXPIRY_WARNING_DAYS)) {
    items.push({
      ...who,
      kind: 'expiring',
      brand: primary.brand,
      last4: primary.last4,
      expMonth: primary.expMonth,
      expYear: primary.expYear,
      expired: lastDayOf(primary) < today,
    })
  }
  return items
}

function rowOf(
  client: Client,
  sub: Subscription,
  facts: { hasCard: boolean; pending: boolean },
  today: string,
): ClientRow {
  const status = clientStatus(sub, facts)
  const months = asPlan(sub.planMonths)
  const charged = facts.hasCard && !sub.endedOn
  return {
    id: client.id,
    name: client.name,
    site: client.siteId,
    kennitala: client.kennitala,
    planMonths: months,
    perMonthOre: charged ? Math.round(planAmount(priceOn(sub, today), months) / months) : null,
    status,
    failedTries: sub.failedTries,
  }
}

/** The kinds in the order the overview lists them: what closes a site first. */
const ATTENTION_ORDER: AttentionItem['kind'][] = ['locked', 'failed', 'noCard', 'expiring']

/** A credit note takes away from what was invoiced, however its amount is signed. */
const signed = (invoice: { kind: 'invoice' | 'credit_note'; amountOre: number }) =>
  invoice.kind === 'credit_note' ? -Math.abs(invoice.amountOre) : invoice.amountOre

const sum = (amounts: number[]) => amounts.reduce((total, n) => total + n, 0)

export async function loadOverview(db: DrizzleD1Database, today: string): Promise<Overview> {
  const year = today.slice(0, 4)
  // No joins here: D1's batch loses columns that two tables both name.
  const [clientRows, subs, cards, pending, users, invoiceRows, otherRows] = await db.batch([
    db.select().from(clients).orderBy(asc(clients.id)),
    db.select().from(subscriptions),
    db
      .select()
      .from(paymentMethods)
      .where(isNull(paymentMethods.removedAt))
      .orderBy(desc(paymentMethods.isPrimary), asc(paymentMethods.id)),
    db.select().from(charges).where(eq(charges.status, 'pending')),
    db.select().from(clientUsers),
    db
      .select()
      .from(invoices)
      .where(like(invoices.issuedOn, `${year}-%`)),
    db
      .select()
      .from(otherIncome)
      .where(like(otherIncome.issuedOn, `${year}-%`)),
  ])

  const rows: ClientRow[] = []
  const attention: AttentionItem[] = []
  for (const client of clientRows) {
    const sub = subs.find((s) => s.clientId === client.id)
    if (!sub) continue
    const primary = cards.find((c) => c.clientId === client.id)
    const facts = {
      hasCard: primary !== undefined,
      pending: pending.some((c) => c.clientId === client.id),
    }
    rows.push(rowOf(client, sub, facts, today))
    const theirs = users.filter((u) => u.clientId === client.id)
    attention.push(...attentionOf(client, sub, primary, theirs, today))
  }

  // A charge on its way changes nothing about a subscription.
  const active = rows.filter((r) => r.status === 'active' || r.status === 'processing')
  // Monthly revenue counts, as the prototype did, those who cancelled: they pay until the end.
  const running = [...active, ...rows.filter((r) => r.status === 'cancelled')]
  const subscriptionIncomeOre = sum(invoiceRows.map(signed))
  return {
    mrrOre: sum(running.map((r) => r.perMonthOre ?? 0)),
    activeClients: active.length,
    year: Number(year),
    subscriptionIncomeOre,
    turnoverOre: subscriptionIncomeOre + sum(otherRows.map((r) => r.amountOre)),
    yearlyLimitOre: YEARLY_LIMIT_ORE,
    attention: attention.sort(
      (a, b) => ATTENTION_ORDER.indexOf(a.kind) - ATTENTION_ORDER.indexOf(b.kind),
    ),
    clients: rows,
  }
}

/** A client's log, newest first; `before` is the id of the oldest entry already shown. */
export async function loadLog(
  db: DrizzleD1Database,
  clientId: number,
  before?: number,
): Promise<LogPage> {
  const [entries, totals] = await db.batch([
    db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.clientId, clientId),
          before === undefined ? undefined : lt(auditLog.id, before),
        ),
      )
      .orderBy(desc(auditLog.id))
      .limit(LOG_PAGE),
    db.select({ total: count() }).from(auditLog).where(eq(auditLog.clientId, clientId)),
  ])
  return {
    entries: entries.map((e) => ({
      id: e.id,
      at: e.createdAt,
      actor: e.actor,
      action: e.action,
      detail: e.detail,
    })),
    total: totals[0]?.total ?? 0,
  }
}

export async function loadClient(
  db: DrizzleD1Database,
  id: number,
  today: string,
): Promise<ClientPage | null> {
  const [clientRows, subs] = await db.batch([
    db.select().from(clients).where(eq(clients.id, id)),
    db.select().from(subscriptions).where(eq(subscriptions.clientId, id)),
  ])
  const client = clientRows[0]
  const sub = subs[0]
  if (!client || !sub) return null

  const view = await subscriptionView(db, client, sub)
  const [allCards, consentRows, users, invoiceRows, pending, links, emails] = await db.batch([
    // Removed cards too: a consent keeps naming the card it was given for.
    db.select().from(paymentMethods).where(eq(paymentMethods.clientId, id)),
    db.select().from(consents).where(eq(consents.clientId, id)).orderBy(desc(consents.id)),
    db.select().from(clientUsers).where(eq(clientUsers.clientId, id)).orderBy(asc(clientUsers.id)),
    db.select().from(invoices).where(eq(invoices.clientId, id)).orderBy(desc(invoices.number)),
    db
      .select()
      .from(charges)
      .where(and(eq(charges.clientId, id), eq(charges.status, 'pending')))
      .orderBy(desc(charges.createdAt)),
    db.select().from(invites).where(eq(invites.clientId, id)).orderBy(desc(invites.id)),
    db
      .select()
      .from(emailsSent)
      .where(and(eq(emailsSent.clientId, id), eq(emailsSent.kind, 'invite'))),
  ])
  const now = new Date().toISOString()

  const primary = view.cards[0]
  const charge = pending[0]
  const facts = { hasCard: primary !== undefined, pending: charge !== undefined }
  return {
    row: rowOf(client, sub, facts, today),
    monthlyPriceOre: priceOn(sub, today),
    pendingPrice:
      sub.pendingPriceOre !== null && sub.pendingPriceFrom !== null && sub.pendingPriceFrom > today
        ? { priceOre: sub.pendingPriceOre, from: sub.pendingPriceFrom }
        : null,
    pendingPlanMonths: view.pendingPlanMonths,
    plans: view.plans,
    payment: view.payment,
    // Our own lock cuts the tries short: the steps would claim tries and a warning never made.
    dunning: lockedByHand(sub) ? null : view.dunning,
    failedSince: sub.failedSince,
    lockedOn: sub.lockedOn,
    lockedByHand: lockedByHand(sub),
    pausedOn: sub.pausedOn,
    endedOn: sub.endedOn,
    contentKeptUntil: view.contentKeptUntil,
    cancel: sub.cancelOn
      ? {
          requestedAt: sub.cancelRequestedAt,
          on: sub.cancelOn,
          reason: sub.cancelReason,
          note: sub.cancelNote,
        }
      : null,
    pendingCharge: charge ? { amountOre: charge.amountOre, createdAt: charge.createdAt } : null,
    cards: view.cards,
    consents: consentRows.map((c) => {
      const card = allCards.find((m) => m.id === c.paymentMethodId)
      return {
        id: c.id,
        at: c.createdAt,
        termsVersion: c.termsVersion,
        userEmail: c.userEmail,
        brand: card?.brand ?? '',
        last4: card?.last4 ?? '',
      }
    }),
    discounts: view.discounts.filter(
      (d) => d.paymentsTotal === null || d.paymentsUsed < d.paymentsTotal,
    ),
    credits: view.credits.filter((c) => !c.used),
    attention: attentionOf(client, sub, primary, users, today),
    users: users.map((u) => {
      const newest = links.find((link) => link.email === u.email)
      const mail = newest && emails.find((e) => e.key === `invite:${String(newest.id)}`)
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        invitedAt: u.invitedAt,
        inviteExpiresAt: u.inviteExpiresAt,
        expired: u.status === 'invited' && (u.inviteExpiresAt ?? now) < now,
        lastSeenAt: u.lastSeenAt,
        accessState: u.accessState,
        inviteId: newest?.id ?? null,
        // A row set up by hand has no link, and so none that failed to go out.
        inviteSent: newest === undefined || Boolean(mail?.sentAt),
      }
    }),
    invoices: invoiceRows.map((i) => {
      const reversed = invoiceRows.find((other) => other.number === i.reversesNumber)
      return {
        number: invoiceNumber(i.issuedOn, i.number),
        date: i.issuedOn,
        periodStart: i.periodStart,
        periodEnd: i.periodEnd,
        amount: signed(i),
        reference: i.providerOrderId,
        reverses: reversed ? invoiceNumber(reversed.issuedOn, reversed.number) : null,
      }
    }),
    log: await loadLog(db, id),
  }
}
