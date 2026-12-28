/* The super admin's Access tokens, signed by a team that exists only in the tests. */
import { sign } from 'hono/jwt'

export const TEAM = 'team.cloudflareaccess.test'
export const AUD = 'super-admin-aud'
export const EMAIL = 'norduo@example.com'

export async function keyPair() {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  return {
    publicJwk: await crypto.subtle.exportKey('jwk', pair.publicKey),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }
}

export type KeyPair = Awaited<ReturnType<typeof keyPair>>

/** A token as Access signs it, valid for ten minutes on the same clock the check reads. */
export function accessToken(key: JsonWebKey, claims: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000)
  return sign(
    { iss: `https://${TEAM}`, aud: [AUD], email: EMAIL, iat: now, exp: now + 600, ...claims },
    { ...key, kid: 'k1' },
    'RS256',
  )
}

/** What the team's certificate address answers. */
export const certs = ({ publicJwk }: KeyPair) =>
  Response.json({ keys: [{ ...publicJwk, kid: 'k1', alg: 'RS256', use: 'sig' }] })
