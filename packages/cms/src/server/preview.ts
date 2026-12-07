/*
 * Draft preview (GLOSSARY: Preview). Vefstjórn asks for a token for one document; the public
 * page takes it as `?forskodun=<token>` and then shows that document's draft. The token is an
 * HMAC over the type, the slug and its expiry, signed with a Worker secret, so the Worker
 * checks it with no D1 read and without the Access cookie.
 */

/** How long a preview link works. */
export const PREVIEW_TTL_MS = 60 * 60 * 1000

/** The query param the public site takes the token in. */
export const PREVIEW_PARAM = 'forskodun'

const encoder = new TextEncoder()

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

const unhex = (text: string): Uint8Array<ArrayBuffer> | null =>
  /^(?:[0-9a-f]{2})+$/.test(text)
    ? Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16))
    : null

const key = (secret: string, usage: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ])

const message = (type: string, slug: string, expires: number) =>
  encoder.encode(`${type}\n${slug}\n${String(expires)}`)

/** A token for one document, valid for an hour from `now`. */
export async function signPreview(
  secret: string,
  type: string,
  slug: string,
  now = Date.now(),
): Promise<string> {
  const expires = now + PREVIEW_TTL_MS
  const mac = await crypto.subtle.sign(
    'HMAC',
    await key(secret, 'sign'),
    message(type, slug, expires),
  )
  return `${String(expires)}.${hex(mac)}`
}

declare const granted: unique symbol

/** Proof that a valid token was shown for one document; only `grantPreview` makes one. */
export interface PreviewGrant {
  readonly [granted]: true
  readonly type: string
  readonly slug: string
}

/**
 * The grant for a token, or null when it is wrong, expired, made for another document or
 * the site has no secret (so a missing secret never opens drafts).
 */
export async function grantPreview(
  secret: string | undefined,
  token: string,
  type: string,
  slug: string,
  now = Date.now(),
): Promise<PreviewGrant | null> {
  if (!secret) return null
  const [expiresText, mac, ...rest] = token.split('.')
  const expires = Number(expiresText)
  const bytes = mac === undefined ? null : unhex(mac)
  if (rest.length > 0 || !Number.isSafeInteger(expires) || expires < now || !bytes) return null
  const ok = await crypto.subtle.verify(
    'HMAC',
    await key(secret, 'verify'),
    bytes,
    message(type, slug, expires),
  )
  return ok ? ({ type, slug } as PreviewGrant) : null
}
