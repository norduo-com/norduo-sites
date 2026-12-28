import type { CardRefusal } from '@norduo/cms/subscription'
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { appendAuditIf } from './db/append'
import { paymentMethods } from './db/schema'
import type { CardGateway } from './gateway'

/*
 * What an administrator does with cards already saved: choose the primary one, or remove one.
 * Neither takes money. Each rule is part of the one condition that both statements of a batch
 * carry: the log entry, written first, and the change. A batch is one transaction, so the two
 * agree, and two requests at once can't both get past a rule. A removed card keeps its row
 * (consents and charges name it) and is never charged: whatever charges a card reads the live
 * ones only.
 */

export interface CardAction {
  /** The client of the signed-in administrator: a card of anyone else is not found. */
  clientId: number
  cardId: number
  /** The administrator's address, for the log. */
  actor: string
}

/** The card, while it is this client's and not removed. */
const live = ({ clientId, cardId }: CardAction) =>
  and(
    eq(paymentMethods.id, cardId),
    eq(paymentMethods.clientId, clientId),
    isNull(paymentMethods.removedAt),
  )

const liveCard = async (db: DrizzleD1Database, action: CardAction) => {
  const [card] = await db.select().from(paymentMethods).where(live(action))
  return card
}

/** The log entry of a change, written only while `when` holds: before the change itself. */
const logEntry = (
  db: DrizzleD1Database,
  action: CardAction,
  name: 'card.primary' | 'card.removed',
  last4: string,
  at: string,
  when: SQL,
) =>
  appendAuditIf(
    db,
    {
      clientId: action.clientId,
      actor: action.actor,
      action: name,
      detail: { paymentMethodId: action.cardId, last4 },
      createdAt: at,
    },
    when,
  )

export async function makePrimary(
  db: DrizzleD1Database,
  action: CardAction,
  now = new Date(),
): Promise<'done' | CardRefusal> {
  const { clientId, cardId } = action
  const card = await liveCard(db, action)
  if (!card) return 'notFound'
  // There is something to change: the card is still there and not primary yet.
  const movable = sql`exists (select 1 from payment_methods where id = ${cardId} and client_id = ${clientId} and removed_at is null and is_primary = 0)`
  const [, moved] = await db.batch([
    logEntry(db, action, 'card.primary', card.last4, now.toISOString(), movable),
    // One statement moves the mark, so there is never a moment with none or two. It asks only
    // that the card is still there: its own writes would change the answer to `movable`.
    db
      .update(paymentMethods)
      .set({ isPrimary: sql`${paymentMethods.id} = ${cardId}` })
      .where(
        and(
          eq(paymentMethods.clientId, clientId),
          isNull(paymentMethods.removedAt),
          sql`${paymentMethods.isPrimary} != (${paymentMethods.id} = ${cardId})`,
          sql`exists (select 1 from payment_methods where id = ${cardId} and client_id = ${clientId} and removed_at is null)`,
        ),
      ),
  ])
  // Nothing moved: it was primary already, or it was removed in the meantime.
  if (moved.meta.changes > 0) return 'done'
  return (await liveCard(db, action)) ? 'done' : 'notFound'
}

export async function removeCard(
  db: DrizzleD1Database,
  { gateway, ...action }: CardAction & { gateway: Pick<CardGateway, 'forget'> | null },
  now = new Date(),
): Promise<'done' | CardRefusal> {
  const { clientId, cardId } = action
  const card = await liveCard(db, action)
  if (!card) return 'notFound'

  const others: SQL = sql`exists (select 1 from payment_methods as other where other.client_id = ${clientId} and other.removed_at is null and other.id != ${cardId})`
  const ended: SQL = sql`exists (select 1 from subscriptions where client_id = ${clientId} and ended_on is not null)`
  // A try on the card page (`try_started_at`) charges the card being typed, not a saved one.
  const waiting: SQL = sql`exists (select 1 from charges where client_id = ${clientId} and status = 'pending' and try_started_at is null)`
  const removable = and(
    live(action),
    sql`not ${waiting}`,
    sql`case when ${others} then ${paymentMethods.isPrimary} = 0 else ${ended} end`,
  )

  const at = now.toISOString()
  const [, removed] = await db.batch([
    logEntry(
      db,
      action,
      'card.removed',
      card.last4,
      at,
      sql`exists (select 1 from ${paymentMethods} where ${removable})`,
    ),
    db.update(paymentMethods).set({ removedAt: at, isPrimary: false }).where(removable),
  ])

  if (removed.meta.changes === 0) {
    // Which rule held it back, read after the fact.
    const held = await liveCard(db, action)
    if (!held) return 'notFound'
    const [why] = await db.all<{ others: number; ended: number }>(
      sql`select ${others} as others, ${ended} as ended`,
    )
    if (why?.others && held.isPrimary) return 'primary'
    if (!why?.others && !why?.ended) return 'lastCard'
    return 'pending'
  }

  // The card is gone here first: whether or not the provider hears of it, it is never charged.
  // That is also why nothing has to be undone if this never finishes: the row is final, and a
  // card left behind at the provider is only a card nobody asks for.
  try {
    if (!gateway) throw new Error('no provider configured')
    await gateway.forget({ providerId: card.providerId, customerId: null })
  } catch (error) {
    console.warn('card-forget', error instanceof Error ? error.message : String(error))
  }
  return 'done'
}
