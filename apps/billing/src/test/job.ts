import { drizzle } from 'drizzle-orm/d1'

import type { ChargeGateway } from '../charge-gateway'
import { clients, paymentMethods, subscriptions } from '../db/schema'
import type { Seller } from '../documents/seller'
import { type FakeCharges, fakeCharges } from '../fake-charges'
import { type Outside, runDailyJob } from '../job/daily'
import type { Email, Mailer } from '../mailer'
import { testDatabase } from './d1'

/** Invented, as all test data is. */
export const testSeller: Seller = {
  name: 'Prófunarþjónustan ApS',
  address: 'Testgade 1, 1000 Teststad',
  cvr: '00000000',
  email: 'hallo@example.com',
  website: 'example.com',
}

export interface NewClient {
  name?: string
  monthlyOre?: number
  planMonths?: number
  nextChargeOn?: string | null
  anchorDay?: number
  /** The provider's card ids, the primary first. */
  cards?: string[]
  pausedOn?: string
  lockedOn?: string
  cancelOn?: string
  endedOn?: string
}

interface FakeMailer extends Mailer {
  sent: Email[]
}

/** A billing database with a fake provider, a fake mailer and a local R2 bucket. */
export async function testBilling() {
  const database = await testDatabase()
  const db = drizzle(database.d1)
  const charges: FakeCharges = fakeCharges()
  const mailer: FakeMailer = {
    sent: [],
    send(email) {
      this.sent.push(email)
      return Promise.resolve()
    },
  }
  const outside: Outside = {
    charges,
    mailer,
    bucket: database.bucket,
    seller: testSeller,
    rate: () => Promise.resolve(19.5),
  }
  let made = 0

  return {
    ...database,
    db,
    charges,
    mailer,
    outside,
    async client({
      name,
      monthlyOre = 12_300,
      planMonths = 1,
      nextChargeOn = '2027-03-10',
      anchorDay,
      cards = [`card_${String(made + 1)}`],
      ...state
    }: NewClient = {}) {
      made += 1
      const createdAt = '2027-01-01T12:00:00.000Z'
      const [client] = await db
        .insert(clients)
        .values({
          siteId: `daemi-${String(made)}`,
          name: name ?? `Dæmi ${String(made)} ehf.`,
          billingEmail: `bokhald${String(made)}@example.com`,
          createdAt,
        })
        .returning()
      if (!client) throw new Error('no client')
      await db.insert(subscriptions).values({
        clientId: client.id,
        monthlyPriceOre: monthlyOre,
        planMonths,
        nextChargeOn,
        anchorDay,
        createdAt,
        ...state,
      })
      for (const [i, providerId] of cards.entries()) {
        await db.insert(paymentMethods).values({
          clientId: client.id,
          providerId,
          brand: 'Visa',
          last4: '4242',
          expMonth: 12,
          expYear: 2031,
          isPrimary: i === 0,
          createdAt,
        })
      }
      return client.id
    },
    /**
     * One run on `day`. `minutes` after 07:00 matters to a run that follows one that stopped
     * halfway: its claim on a charge has to lapse first.
     */
    run(day = '2027-03-10', { minutes = 0, ...with_ }: { minutes?: number } & RunWith = {}) {
      const now = () => new Date(Date.parse(`${day}T06:00:00Z`) + minutes * 60_000)
      const used = with_.dry ? null : { ...outside, ...with_.outside }
      return runDailyJob({ db, day, now }, used)
    },
    /** The rows of one query, for what a test checks. */
    async rows<T = Record<string, unknown>>(query: string): Promise<T[]> {
      const { results } = await database.d1.prepare(query).all<T>()
      return results
    },
  }
}

export interface RunWith {
  dry?: boolean
  outside?: Partial<Outside>
}

export type TestBilling = Awaited<ReturnType<typeof testBilling>>

/**
 * Makes the next call of `target[method]` fail, as if the Worker died there: before the call
 * takes effect, or after it has and before its answer is read.
 */
export function failsOnce<T extends object>(
  target: T,
  method: keyof T,
  when: 'before' | 'after' = 'before',
  error: Error = new Error('the Worker stopped'),
) {
  const original = target[method] as (...args: unknown[]) => Promise<unknown>
  const failing = async (...args: unknown[]) => {
    target[method] = original as T[keyof T]
    if (when === 'after') await original.apply(target, args)
    throw error
  }
  target[method] = failing as T[keyof T]
}

/** A provider that answers slowly, so that two runs overlap. */
export function slow(charges: ChargeGateway): ChargeGateway {
  const later = () => new Promise((done) => setTimeout(done, 30))
  return {
    live: charges.live,
    order: async (id) => {
      await later()
      return charges.order(id)
    },
    ordersFor: async (reference) => {
      await later()
      return charges.ordersFor(reference)
    },
    createOrder: async (order) => {
      await later()
      return charges.createOrder(order)
    },
    pay: async (order, card) => {
      await later()
      return charges.pay(order, card)
    },
  }
}
