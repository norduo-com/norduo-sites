import { and, eq, isNull } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { cardLinks } from './db/schema'

/** How long a link to the card page works. */
export const LINK_TTL_MS = 15 * 60 * 1000

export interface LinkPayload {
  /** The `card_links` row. */
  id: string
  clientId: number
  /** The administrator the link was made for; the consent names them. */
  email: string
  /** Where "back to Vefstjórn" goes. Set by the site, so the page trusts it only once signed. */
  returnTo: string
  /** Epoch milliseconds. */
  exp: number
}

const encoder = new TextEncoder()

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

export const hmacKey = (secret: string, usage: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ])

/** `body.signature`, both base64url: a signed value anyone can read but nobody can change. */
export async function sign(secret: string, value: unknown): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(value)))
  const key = await hmacKey(secret, 'sign')
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body))
  return `${body}.${toBase64Url(new Uint8Array(signature))}`
}

/** The value inside a token `sign` made, or null if it was changed or made with another secret. */
export async function unsign(secret: string, token: string): Promise<unknown> {
  const [body, signature, ...rest] = token.split('.')
  if (!body || !signature || rest.length > 0) return null
  const bytes = fromBase64Url(signature)
  if (!bytes) return null
  const key = await hmacKey(secret, 'verify')
  // `verify` compares in constant time.
  if (!(await crypto.subtle.verify('HMAC', key, bytes, encoder.encode(body)))) return null
  const decoded = fromBase64Url(body)
  if (!decoded) return null
  try {
    return JSON.parse(new TextDecoder().decode(decoded)) as unknown
  } catch {
    return null
  }
}

const isPayload = (value: unknown): value is LinkPayload => {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === 'string' &&
    typeof v.clientId === 'number' &&
    typeof v.email === 'string' &&
    typeof v.returnTo === 'string' &&
    typeof v.exp === 'number'
  )
}

/** Makes a link for `email` and remembers it, so the save that follows can use it up. */
export async function makeLink(
  db: DrizzleD1Database,
  secret: string,
  input: { clientId: number; email: string; returnTo: string },
  now = new Date(),
): Promise<string> {
  const id = crypto.randomUUID()
  const exp = now.getTime() + LINK_TTL_MS
  await db.insert(cardLinks).values({
    id,
    clientId: input.clientId,
    userEmail: input.email,
    createdAt: now.toISOString(),
    expiresAt: new Date(exp).toISOString(),
  })
  return sign(secret, { id, ...input, exp } satisfies LinkPayload)
}

/**
 * What a link is worth right now. A bad signature says nothing about who it was for; an old
 * one that was signed still names its way back; a used one is a card already saved.
 */
export type LinkCheck =
  | { status: 'invalid' }
  | { status: 'expired'; payload: LinkPayload }
  | { status: 'used'; payload: LinkPayload }
  | { status: 'ok'; payload: LinkPayload }

export async function checkLink(
  db: DrizzleD1Database,
  secret: string,
  token: string,
  now = new Date(),
): Promise<LinkCheck> {
  const value = await unsign(secret, token)
  if (!isPayload(value)) return { status: 'invalid' }
  const [row] = await db
    .select()
    .from(cardLinks)
    .where(and(eq(cardLinks.id, value.id), eq(cardLinks.clientId, value.clientId)))
  // Signed, but not ours: made for another database.
  if (!row) return { status: 'invalid' }
  if (row.usedAt) return { status: 'used', payload: value }
  if (value.exp <= now.getTime()) return { status: 'expired', payload: value }
  return { status: 'ok', payload: value }
}

/** Uses a link up. False if it was used already, so only one save gets it. */
export async function claimLink(db: DrizzleD1Database, id: string, now = new Date()) {
  const result = await db
    .update(cardLinks)
    .set({ usedAt: now.toISOString() })
    .where(and(eq(cardLinks.id, id), isNull(cardLinks.usedAt)))
    .run()
  return result.meta.changes === 1
}

/** Gives a link back after a save that failed. */
export const releaseLink = (db: DrizzleD1Database, id: string) =>
  db.update(cardLinks).set({ usedAt: null }).where(eq(cardLinks.id, id)).run()
