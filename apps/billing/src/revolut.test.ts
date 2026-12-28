import { describe, expect, it } from 'vitest'

import { revolutCharges } from './revolut'

/** A fetch that records what it was asked and answers in turn. */
function provider(...answers: [number, unknown][]) {
  const calls: { method: string; url: string; headers: Headers; body: unknown }[] = []
  const fetcher = ((url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const [status, body] = answers[calls.length - 1] ?? [500, {}]
    return Promise.resolve(Response.json(body, { status }))
  }) as typeof fetch
  const charges = revolutCharges({
    secretKey: 'sk_test',
    apiUrl: 'https://sandbox-merchant.revolut.com',
    fetcher,
  })
  return { calls, charges }
}

describe('Revolut', () => {
  it('creates an order in minor units, with our charge id as its reference', async () => {
    const { calls, charges } = provider([201, { id: 'order-1' }])
    expect(
      await charges.createOrder({ reference: 'ch_1', amountOre: 12_300, customerId: 'cus-1' }),
    ).toBe('order-1')

    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://sandbox-merchant.revolut.com/api/orders',
      body: {
        amount: 12_300,
        currency: 'DKK',
        customer: { id: 'cus-1' },
        merchant_order_data: { reference: 'ch_1' },
      },
    })
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer sk_test')
    expect(calls[0]?.headers.get('revolut-api-version')).toBe('2026-10-06')
  })

  it('pays a saved card as the merchant', async () => {
    const { calls, charges } = provider([200, { state: 'captured' }])
    expect(await charges.pay('order-1', 'card-1')).toBe('paid')
    expect(calls[0]).toMatchObject({
      url: 'https://sandbox-merchant.revolut.com/api/orders/order-1/payments',
      body: { saved_payment_method: { type: 'card', id: 'card-1', initiator: 'merchant' } },
    })
  })

  it.each([
    ['completed', 'paid'],
    ['declined', 'refused'],
    ['soft_declined', 'refused'],
    ['failed', 'refused'],
    ['pending', 'inFlight'],
    ['authorisation_passed', 'inFlight'],
    ['authentication_challenge', 'inFlight'],
    ['something_new', 'inFlight'],
  ])('reads a payment that is %s as %s', async (state, result) => {
    const { charges } = provider([200, { state }])
    expect(await charges.pay('order-1', 'card-1')).toBe(result)
  })

  it('takes a 422 as a refusal and anything else it can’t read as unknown', async () => {
    expect(await provider([422, {}]).charges.pay('order-1', 'card-1')).toBe('rejected')
    await expect(provider([500, {}]).charges.pay('order-1', 'card-1')).rejects.toThrow('500')
    await expect(provider([409, {}]).charges.order('order-1')).rejects.toThrow('409')
    await expect(
      provider([401, {}]).charges.createOrder({
        reference: 'ch_1',
        amountOre: 1,
        customerId: null,
      }),
    ).rejects.toThrow('401')
  })

  it.each([
    [{ state: 'pending' }, { paid: false, inFlight: false, closed: false, refused: 0 }],
    [
      { state: 'pending', payments: [{ state: 'declined' }, { state: 'pending' }] },
      { paid: false, inFlight: true, closed: false, refused: 1 },
    ],
    [
      { state: 'completed', payments: [{ state: 'declined' }, { state: 'completed' }] },
      { paid: true, inFlight: false, closed: false, refused: 1 },
    ],
    [{ state: 'authorised' }, { paid: false, inFlight: true, closed: false, refused: 0 }],
    [{ state: 'cancelled' }, { paid: false, inFlight: false, closed: true, refused: 0 }],
  ])('reads the order %o', async (order, state) => {
    const { charges } = provider([200, { id: 'order-1', ...order }])
    expect(await charges.order('order-1')).toEqual({ ...state, reference: null, amountOre: null })
  })

  it('reads an order’s reference and amount, and none off a refund or another currency', async () => {
    const order = {
      id: 'order-1',
      state: 'completed',
      type: 'payment',
      amount: 12_300,
      currency: 'DKK',
      merchant_order_data: { reference: 'ch_1' },
    }
    const read = (over: object) => provider([200, { ...order, ...over }]).charges.order('order-1')
    expect(await read({})).toMatchObject({ reference: 'ch_1', amountOre: 12_300 })
    const made = '2027-03-09T06:00:00.000000Z'
    expect(await read({ created_at: made })).toMatchObject({ createdAt: made })
    expect(await read({ type: 'refund' })).toMatchObject({ reference: null })
    expect(await read({ currency: 'EUR' })).toMatchObject({ amountOre: null })
  })

  it('lists the payment orders made with our reference', async () => {
    const { calls, charges } = provider([
      200,
      {
        orders: [
          { id: 'order-1', type: 'payment' },
          { id: 'order-2', type: 'refund' },
          { id: 'order-3', type: 'payment' },
        ],
      },
    ])
    expect(await charges.ordersFor('ch_1_2027-03-10')).toEqual(['order-1', 'order-3'])
    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: 'https://sandbox-merchant.revolut.com/api/orders?merchant_order_data_reference=ch_1_2027-03-10',
    })
  })

  it('is live only at the production address', () => {
    const at = (apiUrl: string) => revolutCharges({ secretKey: 'x', apiUrl }).live
    expect(at('https://merchant.revolut.com')).toBe(true)
    expect(at('https://sandbox-merchant.revolut.com')).toBe(false)
  })
})
