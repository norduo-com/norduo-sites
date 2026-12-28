import { and, eq, isNotNull, isNull } from 'drizzle-orm'

import { owedCharge } from '../card'
import { clients, emailsSent, paymentMethods, subscriptions } from '../db/schema'
import { failedEmail, type Owed, type Reopening, warningEmail } from '../documents/reminder'
import { dunningSteps, failedKey, warningDue, warningKey } from '../dunning'
import { type Email, sendOnce } from '../mailer'
import { subscriptionView } from '../view'
import { type Job, type LiveJob, log, step } from './context'

/*
 * Phase 6: the emails about what is still owed. One after each automatic try, and a final
 * warning before the lock; each has its own key in `emails_sent`, so it goes once. A closed
 * site and a paused subscription get neither, and a payment the bank is still deciding waits
 * for the answer.
 */

const owing = (job: Job) =>
  job.db
    .select({ sub: subscriptions, client: clients })
    .from(subscriptions)
    .innerJoin(clients, eq(clients.id, subscriptions.clientId))
    .where(
      and(
        isNotNull(subscriptions.failedSince),
        // Nothing is tried while paused, so there is no next try to promise.
        isNull(subscriptions.pausedOn),
        isNull(subscriptions.lockedOn),
        isNull(subscriptions.endedOn),
      ),
    )

type Row = Awaited<ReturnType<typeof owing>>[number]

const sent = async (job: Job, key: string) =>
  (await job.db.select().from(emailsSent).where(eq(emailsSent.key, key)))[0]?.sentAt != null

/** What it takes to open the site once closed, worked out as Áskrift will show it then. */
async function reopening(
  job: Job,
  { sub, client }: Row,
  lockOn: string,
  monthly: boolean,
): Promise<Reopening | null> {
  // A cancelled subscription has no new period to pay along with the old one.
  if (sub.cancelOn) return null
  const view = await subscriptionView(job.db, client, { ...sub, lockedOn: lockOn })
  return view.payment && { amountOre: view.payment.total, monthly }
}

async function remind(job: Job, row: Row, live: LiveJob | null) {
  const { sub, client } = row
  const { failedSince, failedTries } = sub
  if (!failedSince) return
  const charge = await owedCharge(job.db, sub.clientId)
  if (!charge) return

  const { lockOn, tries } = dunningSteps(failedSince, failedTries, null)
  // Past the day of the lock, no email may still say that it is coming.
  if (job.day >= lockOn) return

  // The card the payment was first tried on: the one there is to top up.
  const cardId = charge.attempts?.[0]?.card ?? charge.paymentMethodId
  const [card] = cardId
    ? await job.db.select().from(paymentMethods).where(eq(paymentMethods.id, cardId))
    : []
  const owed: Owed = {
    client: {
      email: client.billingEmail,
      contactName: client.contactName,
      domain: client.domain,
    },
    amountOre: charge.amountOre,
    planMonths: charge.planMonths,
    periodStart: charge.periodStart,
    periodEnd: charge.periodEnd,
    card: card ? { brand: card.brand, last4: card.last4 } : null,
    failedSince,
    lockOn,
  }

  const send = async (key: string, kind: string, build: (job: LiveJob) => Promise<Email>) => {
    if (await sent(job, key)) return
    if (!live) {
      log('would remind', { clientId: sub.clientId, kind })
      return
    }
    const result = await sendOnce(
      job.db,
      live.mailer,
      { key, clientId: sub.clientId, kind, email: await build(live) },
      job.now(),
    )
    if (result === 'sent') job.summary.emailed += 1
    if (result === 'unknown') log('email outcome unknown', { clientId: sub.clientId, kind })
  }

  if (failedTries >= 1 && failedTries <= 3) {
    await send(failedKey(charge.id, failedTries), 'paymentFailed', (run) => {
      const next = tries.slice(failedTries).map((t) => t.date)
      const options = { test: !run.charges.live, day: job.day }
      return Promise.resolve(failedEmail(owed, failedTries, next, run.seller, options))
    })
  }

  const warning = warningDue(failedSince, job.day)
  if (warning) {
    await send(warningKey(charge.id), 'finalWarning', async (run) =>
      warningEmail(
        owed,
        warning.daysLeft,
        await reopening(job, row, warning.lockOn, charge.planMonths === 1),
        run.seller,
        { test: !run.charges.live, day: job.day },
      ),
    )
  }
}

export async function sendReminders(job: Job, live: LiveJob | null) {
  for (const row of await owing(job)) {
    await step(job, { phase: 'remind', clientId: row.sub.clientId }, () => remind(job, row, live))
  }
}
