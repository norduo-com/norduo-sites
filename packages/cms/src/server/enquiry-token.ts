/*
 * Signed tokens for the public enquiry routes (HMAC-SHA-256 with `ENQUIRY_SECRET`):
 * - `put`: lets the browser PUT one photo of one enquiry, for an hour;
 * - `finish`: lets it send the enquiry's email, for an hour;
 * - `view`: the link to a photo in the client's email, until the enquiry is deleted;
 * - `job`: the "Merkja sem verk" link, until the enquiry is deleted.
 * Every message starts with its purpose, so a token for one can't be used for another.
 * Without a secret nothing is signed or accepted, except while ENVIRONMENT=development.
 */

import type { CmsBindings } from './bindings'
import { runMode } from './run-mode'

export type TokenEnv = Pick<CmsBindings, 'ENQUIRY_SECRET' | 'ENVIRONMENT'>

const encoder = new TextEncoder()
/** Local development and tests only; any other environment needs the real secret. */
const DEVELOPMENT_SECRET = 'development-only-enquiry-secret'

export const UPLOAD_TOKEN_SECONDS = 60 * 60

const secretOf = (env: TokenEnv) =>
  env.ENQUIRY_SECRET ?? (runMode(env) === 'development' ? DEVELOPMENT_SECRET : undefined)

const keyOf = (secret: string, usage: KeyUsage) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ])

const toBase64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'))
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/** True when tokens can be made and checked (a secret is set, or this is development). */
export const canSign = (env: TokenEnv) => secretOf(env) !== undefined

async function mac(env: TokenEnv, message: string): Promise<string | null> {
  const secret = secretOf(env)
  if (!secret) return null
  const signature = await crypto.subtle.sign(
    'HMAC',
    await keyOf(secret, 'sign'),
    encoder.encode(message),
  )
  return toBase64Url(signature)
}

async function check(env: TokenEnv, message: string, signature: string | undefined) {
  const secret = secretOf(env)
  const bytes = signature ? fromBase64Url(signature) : null
  if (!secret || !bytes) return false
  return crypto.subtle.verify('HMAC', await keyOf(secret, 'verify'), bytes, encoder.encode(message))
}

/** A time-limited token: `<expiry in seconds>.<signature>`. */
async function expiring(env: TokenEnv, message: string, now: number): Promise<string | null> {
  const exp = Math.floor(now / 1000) + UPLOAD_TOKEN_SECONDS
  const signature = await mac(env, `${message}|${String(exp)}`)
  return signature ? `${String(exp)}.${signature}` : null
}

async function checkExpiring(
  env: TokenEnv,
  message: string,
  token: string | undefined,
  now: number,
) {
  const [exp, signature] = token?.split('.') ?? []
  if (!exp || !/^\d+$/.test(exp) || Number(exp) * 1000 < now) return false
  return check(env, `${message}|${exp}`, signature)
}

export const putToken = (env: TokenEnv, id: string, n: number, now = Date.now()) =>
  expiring(env, `put|${id}|${String(n)}`, now)
export const checkPutToken = (
  env: TokenEnv,
  id: string,
  n: number,
  token: string | undefined,
  now = Date.now(),
) => checkExpiring(env, `put|${id}|${String(n)}`, token, now)

export const finishToken = (env: TokenEnv, id: string, now = Date.now()) =>
  expiring(env, `finish|${id}`, now)
export const checkFinishToken = (
  env: TokenEnv,
  id: string,
  token: string | undefined,
  now = Date.now(),
) => checkExpiring(env, `finish|${id}`, token, now)

export type PhotoKind = 'full' | 'thumb'

export const viewSignature = (env: TokenEnv, id: string, n: number, kind: PhotoKind) =>
  mac(env, `view|${id}|${String(n)}|${kind}`)
export const checkViewSignature = (
  env: TokenEnv,
  id: string,
  n: number,
  kind: PhotoKind,
  signature: string | undefined,
) => check(env, `view|${id}|${String(n)}|${kind}`, signature)

export const jobSignature = (env: TokenEnv, id: string) => mac(env, `job|${id}`)
export const checkJobSignature = (env: TokenEnv, id: string, signature: string | undefined) =>
  check(env, `job|${id}`, signature)
