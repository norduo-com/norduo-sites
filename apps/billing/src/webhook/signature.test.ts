import { createHmac } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { TOLERANCE_MS, verifySignature } from './signature'

/* Fixtures made here: none of them is a secret, an order or a signature of Revolut's. */
const secret = 'wsk_fixture_not_a_real_secret'
const sentAt = 1_804_658_400_000
const body =
  '{"event":"ORDER_COMPLETED","order_id":"00000000-0000-4000-8000-000000000001","merchant_order_ext_ref":"ch_1_2027-03-10"}'
/** `openssl dgst -sha256 -hmac <secret>` over "v1.<sentAt>.<body>". */
const signature = 'v1=c0c4f0d01341b415d130c418dc98b6af0500f96c661e0f89b1309457f4e311f1'

const signed = (key: string, payload = body, at = sentAt) =>
  `v1=${createHmac('sha256', key)
    .update(`v1.${String(at)}.${payload}`)
    .digest('hex')}`

const check = (
  over: Partial<Omit<Parameters<typeof verifySignature>[0], 'body'>> & { body?: string } = {},
) =>
  verifySignature({
    secret,
    timestamp: String(sentAt),
    signature,
    now: sentAt,
    ...over,
    body: new TextEncoder().encode(over.body ?? body),
  })

describe('the webhook signature', () => {
  it('matches the fixture', async () => {
    expect(await check()).toBe(true)
    expect(signed(secret)).toBe(signature)
  })

  it('is taken over the bytes as they came, letters outside ASCII included', async () => {
    const spaced = '{ "event": "ORDER_COMPLETED",\n  "note": "Þórður æ" }'
    expect(await check({ body: spaced, signature: signed(secret, spaced) })).toBe(true)
    expect(
      await check({ body: spaced.replace('  ', ' '), signature: signed(secret, spaced) }),
    ).toBe(false)
  })

  it('may be any one of several, while a secret is rotated', async () => {
    const old = signed('wsk_fixture_the_secret_before')
    expect(await check({ signature: `${old},${signature}` })).toBe(true)
    expect(await check({ signature: `${signature}, ${old}` })).toBe(true)
    expect(await check({ signature: `${old},${old}` })).toBe(false)
  })

  it.each([
    ['another secret', { signature: signed('wsk_fixture_wrong') }],
    ['a changed body', { body: body.replace('COMPLETED', 'CANCELLED') }],
    ['a changed timestamp', { timestamp: String(sentAt + 1) }],
    ['another version', { signature: signature.replace('v1=', 'v2=') }],
    ['a shortened signature', { signature: signature.slice(0, -2) }],
    ['no signature', { signature: undefined }],
    ['no timestamp', { timestamp: undefined }],
    ['a timestamp that is no number', { timestamp: '2027-03-10T06:00:00Z' }],
    ['no secret', { secret: '' }],
  ])('refuses %s', async (_, over) => {
    expect(await check(over)).toBe(false)
  })

  it('refuses a timestamp more than 5 minutes from now, either way', async () => {
    expect(TOLERANCE_MS).toBe(5 * 60 * 1000)
    expect(await check({ now: sentAt + TOLERANCE_MS })).toBe(true)
    expect(await check({ now: sentAt + TOLERANCE_MS + 1 })).toBe(false)
    expect(await check({ now: sentAt - TOLERANCE_MS - 1 })).toBe(false)
  })
})
