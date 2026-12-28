import type { AmountLine, Payment, SubscriptionView } from '@norduo/cms/subscription'
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { claimLink, type LinkPayload, releaseLink } from './card-link'
import { appendAudit, appendConsent } from './db/append'
import { charges, clients, credits, discounts, paymentMethods, subscriptions } from './db/schema'
import type { CardGateway, DeclineReason, ProviderReport, SavedCard } from './gateway'
import { subscriptionView } from './view'

type Client = typeof clients.$inferSelect
type Subscription = typeof subscriptions.$inferSelect
type Charge = typeof charges.$inferSelect

/** What the card page shows and decides, worked out from the same view as Áskrift. */
export interface CardContext {
  client: Client
  subscription: Subscription
  view: SubscriptionView
  /** A payment on its way to the bank, if any: nothing more is charged meanwhile. */
  pending: Charge | undefined
}

export async function loadContext(
  db: DrizzleD1Database,
  clientId: number,
): Promise<CardContext | null> {
  const [client] = await db.select().from(clients).where(eq(clients.id, clientId))
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, clientId))
  if (!client || !subscription) return null
  const [view, pending] = await Promise.all([
    subscriptionView(db, client, subscription),
    db
      .select()
      .from(charges)
      .where(and(eq(charges.clientId, clientId), eq(charges.status, 'pending')))
      .limit(1),
  ])
  return { client, subscription, view, pending: pending[0] }
}

/** What the page tells the client about money. */
export type Due =
  /** Money is owed. `reopen`: the site is closed and this is what opens it. */
  | { kind: 'owed'; payment: Payment; reopen: boolean }
  /** Nothing is owed. `then` says what comes instead. */
  | { kind: 'none'; then: 'next' | 'paused' | 'cancelled' | 'nothing'; payment: Payment | null }

export function dueOf({ view }: CardContext): Due {
  const { state, payment } = view
  // Only the states with money owed carry a payment that is owed rather than scheduled.
  if (payment && (state === 'failed' || state === 'cancelled' || state === 'locked')) {
    return { kind: 'owed', payment, reopen: state === 'locked' }
  }
  if (state === 'active' && payment) return { kind: 'none', then: 'next', payment }
  if (state === 'paused') return { kind: 'none', then: 'paused', payment: null }
  if (state === 'cancelled') return { kind: 'none', then: 'cancelled', payment: null }
  return { kind: 'none', then: 'nothing', payment: null }
}

/**
 * Whether saving a card as the primary card takes the money owed now. Not while a payment is
 * already with the bank, and not for a closed site: reopening one is a charge together with
 * the unlock, which belongs to the site lock (#207).
 */
export function chargesNow(ctx: CardContext): boolean {
  const due = dueOf(ctx)
  return due.kind === 'owed' && !due.reopen && due.payment.total > 0 && !ctx.pending
}

/** The checks run before the page asks the provider for anything. */
export interface Choice {
  /** The card the client wants as primary. The first card always is. */
  primary: boolean
}

export const willBePrimary = (ctx: CardContext, choice: Choice) =>
  ctx.view.cards.length === 0 || choice.primary

/** The failed payment that is owed, newest period first. */
async function owedCharge(db: DrizzleD1Database, clientId: number): Promise<Charge | undefined> {
  const [row] = await db
    .select()
    .from(charges)
    .where(and(eq(charges.clientId, clientId), eq(charges.status, 'failed')))
    .orderBy(sql`${charges.periodStart} desc`)
    .limit(1)
  return row
}

export type StartResult =
  /** `hold` names the try's hold on the owed charge, and is null when the try took none. */
  | { status: 'started'; session: string; charging: boolean; hold: string | null }
  | { status: 'unavailable' }

/** A charge that no try holds: what `tryStartedAt` and `tryId` say once a hold is over. */
const NO_HOLD = { tryStartedAt: null, tryId: null } as const

/**
 * Opens a try at the provider. When the card will be primary and money is owed, the try is
 * that payment, and the owed charge is marked pending so that a second try can't take it again.
 * The hold carries the try's own id, which only that try can use to give it back.
 */
export async function startTry(
  db: DrizzleD1Database,
  gateway: CardGateway,
  ctx: CardContext,
  link: LinkPayload,
  choice: Choice,
): Promise<StartResult> {
  const due = dueOf(ctx)
  const charging = chargesNow(ctx) && willBePrimary(ctx, choice) && due.kind === 'owed'
  let charge: Charge | undefined
  const hold = charging ? crypto.randomUUID() : null
  if (charging) {
    charge = await owedCharge(db, ctx.client.id)
    if (!charge) return { status: 'unavailable' }
    // Only one try gets the charge: the other sees it pending and is refused.
    const taken = await db
      .update(charges)
      .set({ status: 'pending', tryStartedAt: new Date().toISOString(), tryId: hold })
      .where(and(eq(charges.id, charge.id), eq(charges.status, 'failed')))
      .run()
    if (taken.meta.changes !== 1) return { status: 'unavailable' }
  }

  try {
    const { session } = await gateway.begin({
      reference: charge?.id ?? checkReference(link.id),
      amountOre: charging ? due.payment.total : 0,
      customer: { name: ctx.client.name, email: link.email },
    })
    return { status: 'started', session, charging, hold }
  } catch (error) {
    if (charge) await releaseCharge(db, charge.id)
    throw error
  }
}

/** The reference of a try that takes no money. */
export const checkReference = (linkId: string) => `check_${linkId}`

const releaseCharge = (db: DrizzleD1Database, id: string) =>
  db
    .update(charges)
    .set({ status: 'failed', ...NO_HOLD })
    .where(and(eq(charges.id, id), eq(charges.status, 'pending')))
    .run()

/**
 * Frees an owed charge that a try took and never finished (the tab was closed after the card
 * page started it). It counts as abandoned once no link that existed when the try began can
 * still finish it: a link minted later never started it, so it doesn't keep the charge held.
 * A charge the provider has taken over (see `tryStartedAt`) waits for the provider instead.
 */
export const releaseAbandoned = (db: DrizzleD1Database, clientId: number, now = new Date()) =>
  db
    .update(charges)
    .set({ status: 'failed', ...NO_HOLD })
    .where(
      and(
        eq(charges.clientId, clientId),
        eq(charges.status, 'pending'),
        isNotNull(charges.tryStartedAt),
        sql`not exists (
          select 1 from card_links
          where client_id = ${clientId} and used_at is null and expires_at > ${now.toISOString()}
            and created_at <= ${charges.tryStartedAt}
        )`,
      ),
    )
    .run()

/**
 * Gives back the hold a try took when the card field turned the card down before anything was
 * sent (a short CVC, a past expiry): the page starts again from the top, and a new try takes
 * the hold again. Only the try that took the hold can give it back: it names itself with the
 * `hold` that `startTry` answered, so another tab's release, or a late or repeated one from an
 * earlier try, finds a different id (or none) and frees nothing.
 */
export const releaseHold = (db: DrizzleD1Database, clientId: number, hold: string) =>
  db
    .update(charges)
    .set({ status: 'failed', ...NO_HOLD })
    .where(
      and(eq(charges.clientId, clientId), eq(charges.status, 'pending'), eq(charges.tryId, hold)),
    )
    .run()

/** What the client sees after a try, apart from a card that was refused. */
export type Done =
  | { kind: 'paid'; card: string; amountOre: number; iskRate: number | null }
  | { kind: 'saved'; card: string; role: 'primary' | 'backup' }
  | { kind: 'owed'; card: string; role: 'primary' | 'backup'; amountOre: number; locked: boolean }
  | { kind: 'savedUnpaid'; card: string; amountOre: number }
  | { kind: 'pending' }

export type FinishResult =
  | { status: 'done'; done: Done }
  /** Nothing was stored and the link still works: the client may try another card. */
  | { status: 'retry'; reason: DeclineReason | 'cancelled' }
  /** The report is not for this link, or the link was used by a try that finished first. */
  | { status: 'refused' }

export interface Consent {
  termsVersion: string
  textHash: string
  userEmail: string
  ip: string | null
}

const cardText = (card: SavedCard) => `${card.brand} •••• ${card.last4}`

/** The discount and credit lines of a payment, used up by paying it. */
function consumeLines(db: DrizzleD1Database, lines: readonly AmountLine[]): BatchItem<'sqlite'>[] {
  const statements: BatchItem<'sqlite'>[] = []
  for (const line of lines) {
    if (line.kind === 'discount') {
      statements.push(
        db
          .update(discounts)
          .set({ paymentsUsed: sql`${discounts.paymentsUsed} + 1` })
          .where(eq(discounts.id, line.id)),
      )
    } else if (line.kind === 'credit') {
      // A credit's line is negative: what it took off this payment.
      statements.push(
        db
          .update(credits)
          .set({ usedOre: sql`${credits.usedOre} - ${line.amount}` })
          .where(eq(credits.id, line.id)),
      )
    }
  }
  return statements
}

/**
 * Takes the provider's report on a try and stores what it says. The card, its consent and the
 * payment it settled are written in one batch, with the link used up in the same breath; a
 * refused card writes nothing, so the link serves another try.
 */
export async function finishTry(
  db: DrizzleD1Database,
  ctx: CardContext,
  link: LinkPayload,
  report: ProviderReport,
  choice: Choice,
  consent: Consent,
  now = new Date(),
): Promise<FinishResult> {
  const { client } = ctx
  const isCheck = report.reference === checkReference(link.id)
  const [paying] = isCheck
    ? []
    : await db
        .select()
        .from(charges)
        .where(
          and(
            eq(charges.id, report.reference),
            eq(charges.clientId, client.id),
            eq(charges.status, 'pending'),
          ),
        )
  // A report about some other try, or about money this link never asked for.
  if (!isCheck && !paying) return { status: 'refused' }
  if (isCheck && report.amountOre !== 0) return { status: 'refused' }
  if (paying && report.amountOre !== paying.amountOre) return { status: 'refused' }

  const { result } = report
  if (result.status === 'pending') {
    // The provider has the payment now: it stays pending, with its order, until the provider says.
    if (paying) {
      await db
        .update(charges)
        .set({ providerOrderId: result.orderId, ...NO_HOLD })
        .where(and(eq(charges.id, paying.id), eq(charges.status, 'pending')))
    }
    return { status: 'done', done: { kind: 'pending' } }
  }
  if (result.status === 'declined' || result.status === 'cancelled') {
    if (paying) await releaseCharge(db, paying.id)
    return {
      status: 'retry',
      reason: result.status === 'cancelled' ? 'cancelled' : result.reason,
    }
  }

  const { card } = result
  // A try that took the owed payment began as the primary card: the page's later choice can't
  // move the card away from the money it was charged for.
  const primary = paying !== undefined || willBePrimary(ctx, choice)
  const at = now.toISOString()
  const owedNow = dueOf(ctx)
  const owedOre = owedNow.kind === 'owed' ? owedNow.payment.total : 0
  const cardId = sql`(select id from payment_methods where client_id = ${client.id} and provider_id = ${card.providerId})`

  const statements: BatchItem<'sqlite'>[] = [
    ...(primary
      ? [
          db
            .update(paymentMethods)
            .set({ isPrimary: false })
            .where(eq(paymentMethods.clientId, client.id)),
        ]
      : []),
    // A card the client already had, or removed earlier, comes back as the same row; a backup
    // choice never takes the primary mark off a card that has it.
    db
      .insert(paymentMethods)
      .values({
        clientId: client.id,
        providerId: card.providerId,
        brand: card.brand,
        last4: card.last4,
        expMonth: card.expMonth,
        expYear: card.expYear,
        isPrimary: primary,
        createdAt: at,
      })
      .onConflictDoUpdate({
        target: [paymentMethods.clientId, paymentMethods.providerId],
        set: {
          brand: card.brand,
          last4: card.last4,
          expMonth: card.expMonth,
          expYear: card.expYear,
          removedAt: null,
          isPrimary: primary ? true : sql`${paymentMethods.isPrimary}`,
        },
      }),
    // A backup save may find the primary card removed since it began: the oldest card then
    // takes the mark, so there is always exactly one.
    db
      .update(paymentMethods)
      .set({ isPrimary: true })
      .where(
        and(
          sql`${paymentMethods.id} = (select min(id) from payment_methods where client_id = ${client.id} and removed_at is null)`,
          sql`not exists (select 1 from payment_methods where client_id = ${client.id} and removed_at is null and is_primary = 1)`,
        ),
      ),
    appendConsent(db, {
      clientId: client.id,
      paymentMethodId: cardId,
      termsVersion: consent.termsVersion,
      textHash: consent.textHash,
      userEmail: consent.userEmail,
      ip: consent.ip,
      createdAt: at,
    }),
  ]

  let done: Done
  if (paying && result.status === 'saved') {
    // The owed payment is paid: its charge settles, and the subscription is no longer failing.
    const { subscription } = ctx
    statements.push(
      db
        .update(charges)
        .set({
          status: 'succeeded',
          ...NO_HOLD,
          paidAt: at,
          providerOrderId: result.orderId,
          paymentMethodId: cardId,
        })
        .where(eq(charges.id, paying.id)),
      ...consumeLines(db, paying.lines),
      db
        .update(subscriptions)
        .set({
          failedSince: null,
          failedTries: 0,
          // A cancelled subscription has no next payment; otherwise the period just paid ends
          // where the next one begins.
          nextChargeOn: subscription.cancelOn ? subscription.nextChargeOn : paying.periodEnd,
        })
        .where(eq(subscriptions.id, subscription.id)),
    )
    done = {
      kind: 'paid',
      card: cardText(card),
      amountOre: paying.amountOre,
      iskRate: ctx.view.iskRate,
    }
  } else if (paying && result.status === 'savedUnpaid') {
    statements.push(
      db
        .update(charges)
        .set({ status: 'failed', ...NO_HOLD, providerOrderId: result.orderId })
        .where(eq(charges.id, paying.id)),
    )
    done = { kind: 'savedUnpaid', card: cardText(card), amountOre: paying.amountOre }
  } else if (owedNow.kind === 'owed') {
    done = {
      kind: 'owed',
      card: cardText(card),
      role: primary ? 'primary' : 'backup',
      amountOre: owedOre,
      locked: owedNow.reopen,
    }
  } else {
    done = { kind: 'saved', card: cardText(card), role: primary ? 'primary' : 'backup' }
  }

  statements.push(
    appendAudit(db, {
      clientId: client.id,
      actor: consent.userEmail,
      action: 'card.saved',
      detail: { last4: card.last4, primary, paid: done.kind === 'paid', link: link.id },
      createdAt: at,
    }),
  )

  // The link is used up first, so two saves can't both have it; a save that then fails frees it.
  if (!(await claimLink(db, link.id, now))) return { status: 'refused' }
  try {
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
  } catch (error) {
    // The same card saved twice lost the race, or the database failed: nothing was stored.
    console.warn('card-save', error instanceof Error ? error.message : String(error))
    await releaseLink(db, link.id)
    return { status: 'refused' }
  }
  return { status: 'done', done }
}
