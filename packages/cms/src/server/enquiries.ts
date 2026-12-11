import { and, eq, gt, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'

import { enquiries, type EnquiryRow } from '../db/schema'
import {
  ENQUIRY_API,
  ENQUIRY_MONTHS,
  enquirySchema,
  JOB_YEARS,
  MAX_PHOTOS,
  MAX_RAW_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  TURNSTILE_ACTION,
} from '../enquiry'
import type { CmsBindings } from './bindings'
import {
  canSign,
  checkFinishToken,
  checkJobSignature,
  checkPutToken,
  checkViewSignature,
  finishToken,
  jobSignature,
  type PhotoKind,
  putToken,
  type TokenEnv,
  viewSignature,
} from './enquiry-token'
import { ID } from './media'
import { runMode } from './run-mode'

/*
 * Quote-form enquiries (GLOSSARY: Enquiry). The record, the Turnstile check, saving and the
 * notification email are generic; the site supplies what is specific to it through
 * `EnquiryHooks`: which answers are valid, who gets the email and what it says.
 * Decisions: issue #13 (delivery, photos, retention), #45 (this file's photo and retention half).
 */

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
/** The visitor waits for this; with no answer the enquiry is accepted unverified. */
const SITEVERIFY_TIMEOUT_MS = 5_000
/** Per email. Sends run side by side, well inside the 30 s a Worker has after its response. */
const SEND_TIMEOUT_MS = 10_000

export type EnquiryBindings = TokenEnv &
  Pick<CmsBindings, 'DB' | 'MEDIA' | 'EMAIL' | 'ENQUIRY_FROM' | 'TURNSTILE_SECRET'>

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

export interface EnquiryLinks {
  /** One per photo that arrived. `thumb` is missing for a photo the browser couldn't shrink. */
  photos: { n: number; full: string; thumb?: string; type: string }[]
  /** Marks the enquiry as a job; missing when links can't be signed. */
  job?: string
}

export type JobPageState = 'confirm' | 'done' | 'invalid'
export interface JobPageText {
  /** `lang` of the page. */
  lang?: string
  title: string
  text: string
  /** Label of the button that marks the job (state `confirm` only). */
  button?: string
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
  /**
   * The email, in the site's wording. Every value must be escaped in `html`. `links` are the
   * signed URLs of the photos that arrived and of "Merkja sem verk".
   */
  mail: (row: EnquiryRow, env: EnquiryBindings, links: EnquiryLinks) => Promise<EnquiryMail>
  /** The small page behind "Merkja sem verk", in the site's wording. */
  jobPage: (state: JobPageState, env: EnquiryBindings) => Promise<JobPageText>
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

export interface TurnstileFailure {
  /**
   * `no-secret`, `unreachable`, `http-<status>`, or Cloudflare's own error codes
   * (`invalid-input-secret`, `timeout-or-duplicate`, ...).
   */
  reason: string
  /** Siteverify gave no verdict on the token, so the enquiry is accepted unverified. */
  outage: boolean
}

/**
 * Turnstile's siteverify: the token must be fresh, from this form (action) and ours (secret).
 * Returns null when it passes, else why not. An outage is siteverify not answering, answering
 * with an HTTP error, or reporting its own `internal-error`; a rejected token never is.
 */
export async function turnstileFailure(
  token: string,
  ip: string | undefined,
  env: EnquiryBindings,
): Promise<TurnstileFailure | null> {
  const rejected = (reason: string) => ({ reason, outage: false })
  const unavailable = (reason: string) => ({ reason, outage: true })
  if (!env.TURNSTILE_SECRET) {
    return runMode(env) === 'development' ? null : rejected('no-secret')
  }
  try {
    const res = await fetch(SITEVERIFY, {
      method: 'POST',
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
        ...(ip ? { remoteip: ip } : {}),
      }),
    })
    // Siteverify answers 400 with the error codes for a bad secret or token, so read the body.
    const result = await res
      .json<{
        success?: boolean
        action?: string
        'error-codes'?: string[]
        metadata?: { result_with_testing_key?: boolean }
      } | null>()
      .catch(() => null)
    if (res.status >= 500 || res.status === 429 || typeof result?.success !== 'boolean') {
      return unavailable(`http-${String(res.status)}`)
    }
    // Cloudflare's test keys answer with no action; they say so in the metadata, and only
    // when the secret configured is one of the test secrets.
    const tested = result.metadata?.result_with_testing_key === true
    if (result.success) {
      return tested || result.action === TURNSTILE_ACTION
        ? null
        : rejected(`action-${result.action ?? 'none'}`)
    }
    const codes = (result['error-codes'] ?? []).join(',')
    return codes === 'internal-error' ? unavailable(codes) : rejected(codes || 'rejected')
  } catch {
    // The caller logs this reason.
    return unavailable('unreachable')
  }
}

export type EnquiryResult =
  | {
      ok: true
      id: string
      /** Sent when photos follow: one upload token each, then the finish token. */
      uploads: string[]
      finish?: string
    }
  | { ok: false; status: 400 | 403; reason?: string }

const prefixOf = (id: string) => `enquiries/${id}/`
const photoKey = (id: string, n: number, kind: PhotoKind) => `${prefixOf(id)}${String(n)}.${kind}`
const FULL_TYPES = ['image/jpeg', 'image/heic', 'image/heif']

/** The photo number from a URL segment, or null. */
function photoNumber(value: string): number | null {
  return /^\d$/.test(value) && Number(value) < MAX_PHOTOS ? Number(value) : null
}

/** Where a notification that didn't go out is reported (`CmsHooks.reportError`). */
type ReportError = (error: Error) => void

/** How the visitor's request sends the notification. */
export interface Background {
  /** Runs work the response doesn't wait for (`waitUntil`). */
  later: (work: Promise<unknown>) => void
  reportError?: ReportError
}

/**
 * Saves the enquiry. Without photos the client is emailed right after the response; with
 * photos the email waits for the finish call (or the nightly job). A failed email never fails
 * the enquiry, and neither does a Turnstile outage: the enquiry is saved as `unverified`.
 */
export async function receiveEnquiry(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  locales: readonly string[],
  body: unknown,
  ip: string | undefined,
  origin: string,
  background: Background,
): Promise<EnquiryResult> {
  const parsed = enquirySchema(locales).safeParse(body)
  if (!parsed.success) return { ok: false, status: 400 }
  const { token, photos, ...form } = parsed.data
  const failure = hooks.verifyHuman
    ? (await hooks.verifyHuman(token, ip, env))
      ? null
      : { reason: 'rejected', outage: false }
    : await turnstileFailure(token, ip, env)
  if (failure && !failure.outage) {
    console.warn('Enquiry refused: Turnstile check failed', { reason: failure.reason })
    return { ok: false, status: 403, reason: failure.reason }
  }
  if (failure) {
    console.warn('Enquiry accepted unverified: Turnstile unavailable', { reason: failure.reason })
  }
  const checked = await hooks.check(form, env)
  if (!checked) return { ok: false, status: 400 }

  // Without ENQUIRY_SECRET nothing can be signed: the text still goes through, the photos don't.
  const wanted = photos ?? 0
  const signable = canSign(env)
  if (wanted > 0 && !signable) console.error('ENQUIRY_SECRET is not set: photos are dropped')

  const db = drizzle(env.DB)
  const id = crypto.randomUUID()
  await db.insert(enquiries).values({
    id,
    name: form.name,
    email: form.email,
    phone: form.phone,
    service: checked.service ?? null,
    message: form.message,
    locale: form.locale,
    answers: checked.answers,
    origin,
    unverified: failure !== null,
  })

  if (wanted === 0 || !signable) {
    background.later(deliverQuietly(env, hooks, id, background.reportError))
    return { ok: true, id, uploads: [] }
  }
  const uploads = await Promise.all(Array.from({ length: wanted }, (_, n) => putToken(env, id, n)))
  return {
    ok: true,
    id,
    uploads: uploads.filter((t): t is string => t !== null),
    finish: (await finishToken(env, id)) ?? undefined,
  }
}

/** A short name for an error. Its message may quote the enquiry, so that is never used. */
function codeOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown'
  return 'code' in error ? String(error.code) : error.name
}

/** Where an error was thrown, for the logs: the stack's frames, never its message. */
function framesOf(error: unknown): string {
  if (!(error instanceof Error)) return ''
  return (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .slice(0, 6)
    .join('\n')
}

/** Reports a failed notification as a new error with only `message`; a hook that throws is logged. */
function report(reportError: ReportError | undefined, message: string) {
  try {
    reportError?.(new Error(message))
  } catch {
    console.error('Enquiry email report failed')
  }
}

/**
 * Sends the email once. The row is claimed first (pending → failed, atomically), so two finish
 * calls, or a finish and the nightly job, can't both send; a send that dies midway stays
 * `failed` and the nightly job retries it. An email that reaches nobody is reported.
 */
async function deliver(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  id: string,
  from: 'pending' | 'failed',
  reportError: ReportError | undefined,
): Promise<void> {
  const db = drizzle(env.DB)
  const [row] = await db
    .update(enquiries)
    .set({ emailStatus: 'failed' })
    .where(and(eq(enquiries.id, id), eq(enquiries.emailStatus, from)))
    .returning()
  if (!row) return
  const failure = await notify(env, hooks, row).catch((error: unknown) => {
    // Only where it was thrown: the message of a site's hook may quote the enquiry.
    console.error('Enquiry email threw', framesOf(error))
    return codeOf(error)
  })
  if (failure !== null) {
    console.error(`Enquiry email failed (${failure})`)
    report(reportError, `Enquiry email failed (${failure})`)
  }
  // The enquiry is saved: a failed status write must not turn into an error the visitor retries.
  await db
    .update(enquiries)
    .set(
      failure === null ? { emailStatus: 'sent', emailedAt: new Date() } : { emailStatus: 'failed' },
    )
    .where(eq(enquiries.id, id))
    .catch((error: unknown) => {
      console.error('Enquiry status not saved', error)
    })
}

/**
 * `deliver` that never throws: the enquiry is already saved, and one that fails must not stop
 * the rest of the nightly run. After a D1 error on the claim the row keeps its status, so the
 * nightly job sends it.
 */
async function deliverQuietly(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  id: string,
  reportError: ReportError | undefined,
  from: 'pending' | 'failed' = 'pending',
) {
  await deliver(env, hooks, id, from, reportError).catch((error: unknown) => {
    console.error('Enquiry email not sent', error)
    report(reportError, `Enquiry email not sent (${codeOf(error)})`)
  })
}

interface StoredPhoto {
  n: number
  full?: string
  thumb?: boolean
}

/** The photos stored for an enquiry: its R2 objects are `<n>.full` and `<n>.thumb`. */
async function listPhotos(bucket: R2Bucket, id: string): Promise<StoredPhoto[]> {
  const listed = await bucket.list({ prefix: prefixOf(id), include: ['httpMetadata'] })
  const byNumber = new Map<number, StoredPhoto>()
  for (const object of listed.objects) {
    const [, n, kind] = /\/(\d)\.(full|thumb)$/.exec(object.key) ?? []
    if (n === undefined || kind === undefined) continue
    const photo = byNumber.get(Number(n)) ?? { n: Number(n) }
    if (kind === 'thumb') photo.thumb = true
    else photo.full = object.httpMetadata?.contentType
    byNumber.set(photo.n, photo)
  }
  return [...byNumber.values()].filter((p) => p.full).sort((a, b) => a.n - b.n)
}

async function linksOf(env: EnquiryBindings, row: EnquiryRow): Promise<EnquiryLinks> {
  if (!row.origin || !canSign(env)) return { photos: [] }
  const base = `${row.origin}${ENQUIRY_API}/${row.id}`
  const url = async (n: number, kind: PhotoKind) =>
    `${base}/photos/${String(n)}/${kind}?sig=${(await viewSignature(env, row.id, n, kind)) ?? ''}`
  const photos = await Promise.all(
    (await listPhotos(env.MEDIA, row.id)).map(async (p) => ({
      n: p.n,
      type: p.full ?? 'image/jpeg',
      full: await url(p.n, 'full'),
      ...(p.thumb ? { thumb: await url(p.n, 'thumb') } : {}),
    })),
  )
  return { photos, job: `${base}/job?sig=${(await jobSignature(env, row.id)) ?? ''}` }
}

/**
 * One message per recipient, so an address that isn't verified in Cloudflare (`E_RECIPIENT_*`)
 * is skipped and logged while the others still get it. Null when at least one went out, else
 * why none did: `no-recipients`, `not-configured`, or the codes of the failed sends.
 */
async function notify(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  row: EnquiryRow,
): Promise<string | null> {
  const to = await hooks.recipients(env)
  if (to.length === 0) return 'no-recipients'
  const mail = await hooks.mail(row, env, await linksOf(env, row))
  const from = env.ENQUIRY_FROM
  const send =
    hooks.send ??
    (env.EMAIL
      ? async (message: OutgoingEmail) => {
          await env.EMAIL?.send(message)
        }
      : runMode(env) === 'development'
        ? (message: OutgoingEmail) => {
            console.log(`[enquiry email] to ${message.to}: ${message.subject}\n${message.text}`)
            return Promise.resolve()
          }
        : undefined)
  if (!send || !from) return 'not-configured'

  const results = await Promise.all(
    to.map(async (address) => {
      try {
        await inTime(send({ from, to: address, replyTo: row.email, ...mail }))
        return null
      } catch (error) {
        const code = codeOf(error)
        console.error(`Enquiry email to a recipient failed (${code})`)
        return code
      }
    }),
  )
  return results.includes(null) ? null : [...new Set(results)].join(',')
}

/**
 * Gives up on a send after `SEND_TIMEOUT_MS`. The `send_email` binding takes no signal, so the
 * send itself can't be cancelled: one that still goes through later may be sent again by the
 * nightly retry.
 */
function inTime(sending: Promise<void>): Promise<void> {
  const signal = AbortSignal.timeout(SEND_TIMEOUT_MS)
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(Object.assign(new Error('Email send timed out'), { code: 'E_SEND_TIMEOUT' }))
    })
    sending.then(resolve, reject)
  })
}

// ---------- photos ----------

const looksLike = (head: Uint8Array, kind: PhotoKind, type: string) => {
  const jpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
  if (kind === 'thumb' || type === 'image/jpeg') return jpeg
  return String.fromCharCode(...head.subarray(4, 8)) === 'ftyp'
}

/**
 * Streams one photo of a pending enquiry into R2, with no parsing. The token fixes the enquiry
 * and the photo number, so the key never comes from the request; the declared length is
 * checked before the body is read, and R2 refuses a body of any other length.
 */
export async function putPhoto(
  env: EnquiryBindings,
  id: string,
  nValue: string,
  kind: string,
  token: string | undefined,
  request: Request,
): Promise<{ status: 200 | 400 | 403 | 409 | 411 | 413 | 415 }> {
  const n = photoNumber(nValue)
  if (!ID.test(id) || n === null || (kind !== 'full' && kind !== 'thumb')) return { status: 400 }
  if (!(await checkPutToken(env, id, n, token))) return { status: 403 }

  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (kind === 'thumb' ? type !== 'image/jpeg' : !FULL_TYPES.includes(type)) return { status: 415 }
  const length = Number(request.headers.get('content-length'))
  if (
    !request.headers.has('content-length') ||
    !Number.isInteger(length) ||
    length <= 0 ||
    !request.body
  )
    return { status: 411 }
  if (length > (kind === 'thumb' ? MAX_THUMB_BYTES : MAX_RAW_PHOTO_BYTES)) return { status: 413 }

  // Only an enquiry still waiting for its photos takes them: a deleted one would leave orphans.
  const [row] = await drizzle(env.DB)
    .select({ status: enquiries.emailStatus })
    .from(enquiries)
    .where(eq(enquiries.id, id))
  if (row?.status !== 'pending') return { status: 409 }

  const key = photoKey(id, n, kind)
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: type } })
  const head = await env.MEDIA.get(key, { range: { offset: 0, length: 16 } })
  if (!head || !looksLike(new Uint8Array(await head.arrayBuffer()), kind, type)) {
    await env.MEDIA.delete(key)
    return { status: 415 }
  }
  return { status: 200 }
}

/** The browser is done: send the email with the photos that arrived. Safe to repeat. */
export async function finishEnquiry(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  id: string,
  token: string | undefined,
  background: Background,
): Promise<boolean> {
  if (!ID.test(id) || !(await checkFinishToken(env, id, token))) return false
  background.later(deliverQuietly(env, hooks, id, background.reportError))
  return true
}

/**
 * A photo from the email. The type comes from what the Worker stored after checking it, never
 * from the upload, and the response can't run anything or be indexed or cached.
 */
export async function servePhoto(
  env: EnquiryBindings,
  id: string,
  nValue: string,
  kind: string,
  signature: string | undefined,
): Promise<Response> {
  const n = photoNumber(nValue)
  if (!ID.test(id) || n === null || (kind !== 'full' && kind !== 'thumb'))
    return new Response('Not found', { status: 404 })
  if (!(await checkViewSignature(env, id, n, kind, signature)))
    return new Response('Not found', { status: 404 })
  const object = await env.MEDIA.get(photoKey(id, n, kind))
  if (!object) return new Response('Not found', { status: 404 })
  const stored = object.httpMetadata?.contentType ?? ''
  return new Response(object.body, {
    headers: {
      'content-type': FULL_TYPES.includes(stored) ? stored : 'application/octet-stream',
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, noimageindex',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  })
}

// ---------- "Merkja sem verk" ----------

const page = (text: JobPageText, state: JobPageState, signature: string) => {
  const button =
    state === 'confirm' && text.button
      ? `<form method="post" action="?sig=${encodeURIComponent(signature)}"><button type="submit">${escapeHtml(text.button)}</button></form>`
      : ''
  return (
    `<!doctype html><html lang="${escapeHtml(text.lang ?? 'en')}"><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">` +
    `<title>${escapeHtml(text.title)}</title>` +
    `<body style="font:16px/1.5 system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem">` +
    `<h1 style="font-size:1.5rem">${escapeHtml(text.title)}</h1><p>${escapeHtml(text.text)}</p>${button}</body></html>`
  )
}

/**
 * The link in the email opens a confirmation page; the button marks the enquiry as a job (a
 * POST, so a mail scanner opening links can't mark it). Marking again keeps the first date.
 */
export async function jobRoute(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  id: string,
  signature: string | undefined,
  mark: boolean,
): Promise<Response> {
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
  }
  const db = drizzle(env.DB)
  const valid = ID.test(id) && (await checkJobSignature(env, id, signature))
  const [row] = valid
    ? await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, id))
    : []
  if (!row) {
    return new Response(page(await hooks.jobPage('invalid', env), 'invalid', ''), {
      status: 404,
      headers,
    })
  }
  if (mark) {
    await db
      .update(enquiries)
      .set({ jobAt: new Date() })
      .where(and(eq(enquiries.id, id), isNull(enquiries.jobAt)))
  }
  const state = mark ? 'done' : 'confirm'
  return new Response(page(await hooks.jobPage(state, env), state, signature ?? ''), { headers })
}

// ---------- retention and retry ----------

/** Deletes the enquiry's photos, then the row, so a half-done delete is found again. */
export async function deleteEnquiry(env: EnquiryBindings, id: string): Promise<void> {
  let cursor: string | undefined
  do {
    const listed = await env.MEDIA.list({ prefix: prefixOf(id), cursor })
    if (listed.objects.length > 0) await env.MEDIA.delete(listed.objects.map((o) => o.key))
    cursor = listed.truncated ? listed.cursor : undefined
  } while (cursor)
  await drizzle(env.DB).delete(enquiries).where(eq(enquiries.id, id))
}

/*
 * Per night, so one run stays inside the free plan's 50 D1 queries per invocation. The cron
 * also runs the backup (5 queries with the media copy) and the translation retry, in the same
 * invocation. A delivery costs about 5 queries (claim, recipients, services twice, status), a
 * deletion 1, plus 3 selects: 4 × 5 + 6 + 3 = 29, so about 34 with the backup. Whatever is left
 * over waits for the next night.
 */
const DELETE_BATCH = 6
/** Emails sent per night, failed ones first, then enquiries whose browser stopped. */
const DELIVER_BATCH = 4
/** A pending enquiry this old will not get its finish call: send what arrived. */
const PENDING_GRACE_MS = 2 * 60 * 60 * 1000
/** A failed email is retried for this long, then left (the client can still read it in D1). */
const RETRY_DAYS = 14

const DAY = 24 * 60 * 60 * 1000

function yearsBefore(now: Date, years: number) {
  const date = new Date(now)
  date.setUTCFullYear(date.getUTCFullYear() - years)
  return date
}

/**
 * The nightly job: deletes enquiries past retention (12 months, or 4 years from marking as a
 * job), sends the email of enquiries whose browser stopped before finishing, and retries
 * failed emails. An email that fails again is reported through `reportError`.
 */
export async function runEnquiryJobs(
  env: EnquiryBindings,
  hooks: EnquiryHooks,
  { reportError, now = new Date() }: { reportError?: ReportError; now?: Date } = {},
): Promise<void> {
  const db = drizzle(env.DB)
  const expired = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(
      or(
        and(
          isNull(enquiries.jobAt),
          lt(enquiries.createdAt, yearsBefore(now, ENQUIRY_MONTHS / 12)),
        ),
        and(isNotNull(enquiries.jobAt), lt(enquiries.jobAt, yearsBefore(now, JOB_YEARS))),
      ),
    )
    .limit(DELETE_BATCH)
  for (const { id } of expired) {
    await deleteEnquiry(env, id).catch((error: unknown) => {
      console.error('Enquiry not deleted', error)
    })
  }

  const failed = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.emailStatus, 'failed'),
        gt(enquiries.createdAt, new Date(now.getTime() - RETRY_DAYS * DAY)),
      ),
    )
    .limit(DELIVER_BATCH)
  // One enquiry that throws must not stop the rest of the run.
  const attempt = (id: string, from: 'pending' | 'failed') =>
    deliverQuietly(env, hooks, id, reportError, from)
  for (const { id } of failed) await attempt(id, 'failed')

  const stale = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.emailStatus, 'pending'),
        lt(enquiries.createdAt, new Date(now.getTime() - PENDING_GRACE_MS)),
      ),
    )
    .limit(DELIVER_BATCH - failed.length)
  for (const { id } of stale) await attempt(id, 'pending')
}
