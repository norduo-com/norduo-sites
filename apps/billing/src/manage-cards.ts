import type { CardRefusal } from '@norduo/cms/subscription'
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { appendAuditIf } from './db/append'
import { paymentMethods } from './db/schema'
import type { CardGateway } from './gateway'

/*
 * What an administrator does with cards already saved: choose the primary one, or remove one.
 * Neither takes money. Each rule is in the `where` of the one statement that writes, so two
 * requests at once can't both get past it, and the log entry goes in the same batch, written
 * only if that statement changed something. A removed card keeps its row (consents and charges
 * name it) and is never charged: whatever charges a card reads the live ones only.
 */

export interface CardAction {
  /** The client of the signed-in administrator: a card of anyone else is not found. */
  clientId: number
  cardId: number
  /** The administrator's address, for the log. */
  actor: string
}

const liveCard = async (db: DrizzleD1Database, { clientId, cardId }: CardAction) => {
  const [card] = await db
    .select()
    .from(paymentMethods)
    .where(
      and(
        eq(paymentMethods.id, cardId),
        eq(paymentMethods.clientId, clientId),
        isNull(paymentMethods.removedAt),
      ),
    )
  return card
}

const logEntry = (
  db: DrizzleD1Database,
  action: CardAction,
  name: 'card.primary' | 'card.removed',
  last4: string,
  at: string,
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
    // The statement before this one in the batch.
    sql`changes() > 0`,
  )

export async function makePrimary(
  db: DrizzleD1Database,
  action: CardAction,
  now = new Date(),
): Promise<'done' | CardRefusal> {
  const { clientId, cardId } = action
  const card = await liveCard(db, action)
  if (!card) return 'notFound'
  const stillThere = sql`exists (select 1 from payment_methods where id = ${cardId} and client_id = ${clientId} and removed_at is null)`
  const [moved] = await db.batch([
    // One statement moves the mark, so there is never a moment with none or two.
    db
      .update(paymentMethods)
      .set({ isPrimary: sql`${paymentMethods.id} = ${cardId}` })
      .where(
        and(
          eq(paymentMethods.clientId, clientId),
          isNull(paymentMethods.removedAt),
          sql`${paymentMethods.isPrimary} != (${paymentMethods.id} = ${cardId})`,
          stillThere,
        ),
      ),
    logEntry(db, action, 'card.primary', card.last4, now.toISOString()),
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

  const at = now.toISOString()
  const [removed] = await db.batch([
    db
      .update(paymentMethods)
      .set({ removedAt: at, isPrimary: false })
      .where(
        and(
          eq(paymentMethods.id, cardId),
          eq(paymentMethods.clientId, clientId),
          isNull(paymentMethods.removedAt),
          sql`not ${waiting}`,
          sql`case when ${others} then ${paymentMethods.isPrimary} = 0 else ${ended} end`,
        ),
      ),
    logEntry(db, action, 'card.removed', card.last4, at),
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
  try {
    if (!gateway) throw new Error('no provider configured')
    await gateway.forget({ providerId: card.providerId, customerId: null })
  } catch (error) {
    console.warn('card-forget', error instanceof Error ? error.message : String(error))
  }
  return 'done'
}
