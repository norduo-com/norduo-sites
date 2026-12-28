import { hmacKey } from '../card-link'

/*
 * Revolut's signature on a webhook. `Revolut-Signature` is "v1=<hex>": an HMAC-SHA256, keyed with
 * the webhook's signing secret, over "v1.{Revolut-Request-Timestamp}.{raw body}", the timestamp
 * in milliseconds. While a secret is being rotated the header carries one signature for each
 * secret still alive, separated by commas.
 */

/** How far a timestamp may be from now: an older one may be a recorded request played again. */
export const TOLERANCE_MS = 5 * 60 * 1000

/** More than the secrets that can be alive at once: the rest of a long header isn't tried. */
const MOST_SIGNATURES = 10

const SIGNATURE = /^v1=([0-9a-f]{64})$/i

const fromHex = (hex: string) =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))

export async function verifySignature({
  secret,
  body,
  timestamp,
  signature,
  now,
}: {
  secret: string
  /** The bytes as they arrived: parsing and writing them again would change them. */
  body: Uint8Array
  timestamp: string | undefined
  signature: string | undefined
  /** Epoch milliseconds. */
  now: number
}): Promise<boolean> {
  if (!secret || !signature || !timestamp || !/^\d{1,16}$/.test(timestamp)) return false
  if (Math.abs(now - Number(timestamp)) > TOLERANCE_MS) return false

  const head = new TextEncoder().encode(`v1.${timestamp}.`)
  const payload = new Uint8Array(head.length + body.length)
  payload.set(head)
  payload.set(body, head.length)

  const key = await hmacKey(secret, 'verify')
  for (const part of signature.split(',').slice(0, MOST_SIGNATURES)) {
    const hex = SIGNATURE.exec(part.trim())?.[1]
    // `verify` compares in constant time.
    if (hex && (await crypto.subtle.verify('HMAC', key, fromHex(hex), payload))) return true
  }
  return false
}
