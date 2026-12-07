import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'

import { enquiries, type EnquiryRow } from '../db/schema'
import { enquirySchema, TURNSTILE_ACTION } from '../enquiry'

/*
 * Quote-form enquiries (GLOSSARY: Enquiry). The record, the Turnstile check, saving and the
 * notification email are generic; the site supplies what is specific to it through
 * `EnquiryHooks`: which answers are valid, who gets the email and what it says.
 * Decisions: issue #13. Photos, retry and retention come with #45.
 */

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

export interface EnquiryBindings {
  DB: D1Database
  /** `send_email` binding. Without it nothing is sent (the status stays `failed`). */
  EMAIL?: SendEmail
  /** Sender of the notification, e.g. "Berghald <fyrirspurnir@mail.example.com>". */
  ENQUIRY_FROM?: string
  /** Turnstile secret (`wrangler secret put TURNSTILE_SECRET`). Required outside development. */
  TURNSTILE_SECRET?: string
  /** Only "development" may skip Turnstile and print mail instead of sending it. */
  ENVIRONMENT?: string
}

/** What the form sent, after the shared checks. */
export interface EnquiryForm {
  name: string
  email: string
  phone?: string
  service?: string
  message: string
  locale: string
  answers: Record<string, string>
}

export interface EnquiryMail {
  subject: string
  text: string
  html: string
}

export interface EnquiryHooks {
  /**
   * The site's check of `service` and `answers` against its question sets. Returns what to
   * store (unknown answers dropped), or null to refuse the enquiry.
   */
  check: (
    form: EnquiryForm,
    env: EnquiryBindings,
  ) => Promise<Pick<EnquiryForm, 'service' | 'answers'> | null>
  /** Addresses to notify, e.g. from the site's settings. */
  recipients: (env: EnquiryBindings) => Promise<readonly string[]>
  /** The email, in the site's wording. Every value must be escaped in `html`. */
  mail: (row: EnquiryRow, env: EnquiryBindings) => Promise<EnquiryMail>
  /** Replace the Turnstile check (tests). */
  verifyHuman?: (token: string, ip: string | undefined, env: EnquiryBindings) => Promise<boolean>
  /** Replace `env.EMAIL.send` (tests). */
  send?: (message: OutgoingEmail) => Promise<void>
}

export interface OutgoingEmail {
  from: string
  to: string
  replyTo: string
  subject: string
  text: string
  html: string
}

/** Escapes text for HTML email bodies. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Turnstile's siteverify: the token must be fresh, from this form (action) and ours (secret).
 * Returns null when it passes, else why not: `no-secret`, `unreachable`, `http-<status>`, or
 * Cloudflare's own error codes (`invalid-input-secret`, `timeout-or-duplicate`, ...).
 */
export async function turnstileFailure(
  token: string,
  ip: string | undefined,
  env: EnquiryBindings,
): Promise<string | null> {
  if (!env.TURNSTILE_SECRET) return env.ENVIRONMENT === 'development' ? null : 'no-secret'
  try {
    const res = await fetch(SITEVERIFY, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
        ...(ip ? { remoteip: ip } : {}),
      }),
    })
    // Siteverify answers 400 with the error codes for a bad secret or token, so read the body.
    const result = await res
      .json<{
        success: boolean
        action?: string
        'error-codes'?: string[]
        metadata?: { result_with_testing_key?: boolean }
      }>()
      .catch(() => null)
    if (!result) return `http-${String(res.status)}`
    // Cloudflare's test keys answer with no action; they say so in the metadata, and only
    // when the secret configured is one of the test secrets.
    const tested = result.metadata?.result_with_testing_key === true
    if (result.success && (tested || result.action === TURNSTILE_ACTION)) return null
    return result.success
      ? `action-${result.action ?? 'none'}`
      : (result['error-codes'] ?? []).join(',') || 'rejected'
  } catch {
    return 'unreachable'
  }
}

export type EnquiryResult =
  { ok: true; id: string } | { ok: false; status: 400 | 403; reason?: string }

/** Saves the enquiry, then emails the client. A failed email never fails the enquiry. */
export async function receiveEnquiry(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  locales: readonly string[],
  body: unknown,
  ip: string | undefined,
): Promise<EnquiryResult> {
  const parsed = enquirySchema(locales).safeParse(body)
  if (!parsed.success) return { ok: false, status: 400 }
  const { token, ...form } = parsed.data
  const failure = hooks.verifyHuman
    ? (await hooks.verifyHuman(token, ip, env))
      ? null
      : 'rejected'
    : await turnstileFailure(token, ip, env)
  if (failure !== null) {
    console.warn('Enquiry refused: Turnstile check failed', { reason: failure })
    return { ok: false, status: 403, reason: failure }
  }
  const checked = await hooks.check(form, env)
  if (!checked) return { ok: false, status: 400 }

  const db = drizzle(env.DB)
  const id = crypto.randomUUID()
  const [row] = await db
    .insert(enquiries)
    .values({
      id,
      name: form.name,
      email: form.email,
      phone: form.phone,
      service: checked.service ?? null,
      message: form.message,
      locale: form.locale,
      answers: checked.answers,
    })
    .returning()

  const sent = await (row ? notify(env, hooks, row) : Promise.resolve(false)).catch(
    (error: unknown) => {
      console.error('Enquiry email failed', error)
      return false
    },
  )
  // The enquiry is saved: a failed status write must not turn into an error the visitor retries.
  await db
    .update(enquiries)
    .set(sent ? { emailStatus: 'sent', emailedAt: new Date() } : { emailStatus: 'failed' })
    .where(eq(enquiries.id, id))
    .catch((error: unknown) => {
      console.error('Enquiry status not saved', error)
    })
  return { ok: true, id }
}

/**
 * One message per recipient, so an address that isn't verified in Cloudflare (`E_RECIPIENT_*`)
 * is skipped and logged while the others still get it. True when at least one went out.
 */
async function notify(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  row: EnquiryRow,
): Promise<boolean> {
  const to = await hooks.recipients(env)
  if (to.length === 0) return false
  const mail = await hooks.mail(row, env)
  const from = env.ENQUIRY_FROM
  const send =
    hooks.send ??
    (env.EMAIL
      ? (message: OutgoingEmail) => env.EMAIL?.send(message).then(() => undefined)
      : env.ENVIRONMENT === 'development'
        ? (message: OutgoingEmail) => {
            console.log(`[enquiry email] to ${message.to}: ${message.subject}\n${message.text}`)
            return Promise.resolve()
          }
        : undefined)
  if (!send || !from) return false

  let sent = 0
  for (const address of to) {
    try {
      await send({ from, to: address, replyTo: row.email, ...mail })
      sent++
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown'
      console.error(`Enquiry email to a recipient failed (${code})`)
    }
  }
  return sent > 0
}
