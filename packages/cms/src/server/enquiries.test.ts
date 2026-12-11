import { inspect } from 'node:util'

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { text } from '../fields'
import { testDatabase } from '../test/d1'
import type { OutgoingEmail } from './enquiries'
import { createCmsApi, type EnquiryHooks, runEnquiryJobs } from './index'

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is', 'en'],
    defaultLocale: 'is',
  },
  collections: { equipment: { fields: { name: text() } } },
})

let db: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
  vi.restoreAllMocks()
})

const sent: OutgoingEmail[] = []

function hooks(overrides: Partial<EnquiryHooks> = {}): EnquiryHooks {
  sent.length = 0
  return {
    check: (form) =>
      Promise.resolve(
        form.service === 'garden' || form.service === undefined
          ? { service: form.service, answers: { area: form.answers.area ?? '' } }
          : null,
      ),
    recipients: () => Promise.resolve(['a@example.com', 'bad@example.com', 'b@example.com']),
    mail: (row, _env, links) =>
      Promise.resolve({
        subject: `Fyrirspurn – ${row.name}`,
        text: [row.message, ...links.photos.map((p) => p.full), links.job ?? ''].join('\n'),
        html: '<p></p>',
      }),
    jobPage: (state) => Promise.resolve({ title: `job ${state}`, text: 'text', button: 'Merkja' }),
    verifyHuman: (token) => Promise.resolve(token === 'good'),
    send: (message) => {
      if (message.to === 'bad@example.com') {
        return Promise.reject(
          Object.assign(new Error('nope'), { code: 'E_RECIPIENT_NOT_VERIFIED' }),
        )
      }
      sent.push(message)
      return Promise.resolve()
    },
    ...overrides,
  }
}

const body = {
  name: 'Jón',
  email: 'jon@example.com',
  phone: '555 0100',
  message: 'Vantar hellulögn',
  locale: 'en',
  service: 'garden',
  answers: { area: '40', extra: 'dropped?' },
  token: 'good',
}

// The email goes out after the response, in `waitUntil`: collect that work so a test can wait.
const pending: Promise<unknown>[] = []
const executionCtx = {
  waitUntil: (work: Promise<unknown>) => void pending.push(work),
  passThroughOnException: () => undefined,
  props: {},
}
const settle = () => Promise.all(pending.splice(0))

const bindings = () => ({
  DB: db.d1,
  MEDIA: db.r2,
  ENQUIRY_SECRET: 'test-secret',
  ENQUIRY_FROM: 'Berghald <f@mail.example.com>',
})

const submission = (payload: unknown) => ({
  method: 'POST',
  body: JSON.stringify(payload),
  headers: { 'content-type': 'application/json' },
})

async function post(h: EnquiryHooks, payload: unknown, env: Record<string, unknown> = {}) {
  const app = createCmsApi(cms, { enquiries: h })
  const res = await app.request(
    '/enquiries',
    submission(payload),
    { ...bindings(), ...env },
    executionCtx,
  )
  await settle()
  return res
}

const rows = () =>
  db.d1
    .prepare('select name, locale, service, answers, email_status, emailed_at from enquiries')
    .all<{
      name: string
      locale: string
      service: string
      answers: string
      email_status: string
      emailed_at: number | null
    }>()
    .then((r) => r.results)

const first = async () => {
  const [row] = await rows()
  if (!row) throw new Error('No enquiry saved')
  return row
}

describe('POST /enquiries', () => {
  it('saves with its locale, emails each recipient, and skips one that fails', async () => {
    const res = await post(hooks(), body)
    expect(res.status).toBe(200)
    const row = await first()
    expect(row).toMatchObject({
      name: 'Jón',
      locale: 'en',
      service: 'garden',
      email_status: 'sent',
    })
    expect(JSON.parse(row.answers)).toEqual({ area: '40' })
    expect(row.emailed_at).not.toBeNull()
    expect(sent.map((m) => m.to)).toEqual(['a@example.com', 'b@example.com'])
    expect(sent[0]).toMatchObject({
      replyTo: 'jon@example.com',
      from: 'Berghald <f@mail.example.com>',
    })
  })

  it('still answers ok and marks the enquiry failed when no email goes out', async () => {
    const res = await post(hooks({ recipients: () => Promise.resolve([]) }), body)
    expect(res.status).toBe(200)
    expect((await first()).email_status).toBe('failed')
  })

  it('does not email without a sender address', async () => {
    const res = await post(hooks(), body, { ENQUIRY_FROM: undefined })
    expect(res.status).toBe(200)
    expect(sent).toEqual([])
    expect((await first()).email_status).toBe('failed')
  })

  it('rejects a failed Turnstile check without saving', async () => {
    expect((await post(hooks(), { ...body, token: 'bad' })).status).toBe(403)
    expect(await rows()).toEqual([])
  })

  it('rejects bad input, an unknown locale and answers the site refuses', async () => {
    for (const payload of [
      { ...body, email: 'nope' },
      { ...body, name: '' },
      { ...body, phone: '' },
      { ...body, message: 'x'.repeat(4001) },
      { ...body, locale: 'de' },
      { ...body, service: 'unknown' },
    ]) {
      expect((await post(hooks(), payload)).status).toBe(400)
    }
    expect((await post(hooks(), 'not json')).status).toBe(400)
    expect(await rows()).toEqual([])
  })

  it('fails closed outside development when no Turnstile secret is set', async () => {
    const real = hooks({ verifyHuman: undefined })
    expect((await post(real, body, { ENVIRONMENT: 'production' })).status).toBe(403)
    expect((await post(real, body, { ENVIRONMENT: 'development' })).status).toBe(200)
  })

  it('checks the Turnstile token and action with siteverify', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ success: true, action: 'quote' }))
    const real = hooks({ verifyHuman: undefined })
    expect((await post(real, body, { TURNSTILE_SECRET: 's' })).status).toBe(200)
    expect(fetchMock.mock.calls[0]?.[0] as string).toContain('/turnstile/v0/siteverify')

    fetchMock.mockResolvedValue(Response.json({ success: true, action: 'other' }))
    expect((await post(real, body, { TURNSTILE_SECRET: 's' })).status).toBe(403)
    fetchMock.mockResolvedValue(Response.json({ success: false }))
    expect((await post(real, body, { TURNSTILE_SECRET: 's' })).status).toBe(403)
  })

  it('refuses a body over 16 KB before reading it', async () => {
    const app = createCmsApi(cms, { enquiries: hooks() })
    const res = await app.request(
      '/enquiries',
      { method: 'POST', headers: { 'content-length': '20000' }, body: '{}' },
      { DB: db.d1, MEDIA: db.r2 },
    )
    expect(res.status).toBe(413)
  })

  it('says why the Turnstile check failed, with Cloudflare’s error codes', async () => {
    const real = hooks({ verifyHuman: undefined })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: false, 'error-codes': ['invalid-input-secret'] }),
    )
    const res = await post(real, body, { TURNSTILE_SECRET: 's' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Rejected', reason: 'invalid-input-secret' })
    expect(await (await post(real, body)).json()).toEqual({
      error: 'Rejected',
      reason: 'no-secret',
    })
  })

  it('accepts the answer of Cloudflare’s test keys, which carries no action', async () => {
    const real = hooks({ verifyHuman: undefined })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, metadata: { result_with_testing_key: true } }),
    )
    expect((await post(real, body, { TURNSTILE_SECRET: 's' })).status).toBe(200)
  })

  const unverified = () =>
    db.d1
      .prepare('select unverified from enquiries')
      .all<{ unverified: number }>()
      .then((r) => r.results.map((row) => row.unverified))

  it.each<[string, () => Promise<Response>]>([
    ['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
    ['answers with a server error', () => Promise.resolve(new Response('oops', { status: 503 }))],
    [
      'answers a server error with a verdict in it',
      () => Promise.resolve(Response.json({ success: false }, { status: 500 })),
    ],
    ['rate-limits', () => Promise.resolve(new Response('slow down', { status: 429 }))],
    ['answers something unreadable', () => Promise.resolve(new Response('<html></html>'))],
    [
      'reports its own internal error',
      () => Promise.resolve(Response.json({ success: false, 'error-codes': ['internal-error'] })),
    ],
  ])('accepts the enquiry as unverified when siteverify %s', async (_, answer) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(globalThis, 'fetch').mockImplementation(answer)
    const res = await post(hooks({ verifyHuman: undefined }), body, { TURNSTILE_SECRET: 's' })
    expect(res.status).toBe(200)
    expect(await unverified()).toEqual([1])
    expect(sent).toHaveLength(2)
  })

  it('refuses a token siteverify rejects, even with a 400', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: false, 'error-codes': ['invalid-input-response'] }, { status: 400 }),
    )
    const res = await post(hooks({ verifyHuman: undefined }), body, { TURNSTILE_SECRET: 's' })
    expect(res.status).toBe(403)
    expect(await rows()).toEqual([])
  })

  it('waits 5 seconds for siteverify', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ success: true, action: 'quote' }),
    )
    await post(hooks({ verifyHuman: undefined }), body, { TURNSTILE_SECRET: 's' })
    expect(timeout).toHaveBeenCalledWith(5_000)
    expect(await unverified()).toEqual([0])
  })

  it('is not mounted without the site hooks', async () => {
    const res = await createCmsApi(cms).request('/enquiries', { method: 'POST' }, { DB: db.d1 })
    expect(res.status).toBe(404)
  })
})

describe('the notification email', () => {
  /** A send that waits until the test lets it go. */
  function heldSend() {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    return {
      send: () => held,
      release: () => {
        release()
      },
    }
  }

  it('is sent after the visitor has the answer', async () => {
    const { send, release } = heldSend()
    const api = createCmsApi(cms, { enquiries: hooks({ send }) })
    const res = await api.request('/enquiries', submission(body), bindings(), executionCtx)
    expect(res.status).toBe(200)
    expect((await first()).emailed_at).toBeNull()
    release()
    await settle()
    expect((await first()).email_status).toBe('sent')
  })

  it('is sent after the answer to the finish call too', async () => {
    const { send, release } = heldSend()
    const api = createCmsApi(cms, { enquiries: hooks({ send }) })
    const begun = await api.request(
      '/enquiries',
      submission({ ...body, photos: 1 }),
      bindings(),
      executionCtx,
    )
    const { id, finish } = await begun.json<{ id: string; finish: string }>()
    const res = await api.request(
      `/enquiries/${id}/finish?t=${encodeURIComponent(finish)}`,
      { method: 'POST' },
      bindings(),
      executionCtx,
    )
    expect(res.status).toBe(200)
    expect((await first()).emailed_at).toBeNull()
    release()
    await settle()
    expect((await first()).email_status).toBe('sent')
  })

  /** Sends give up after milliseconds instead of seconds. */
  function quickTimeout() {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const real = AbortSignal.timeout.bind(AbortSignal)
    return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(20))
  }
  const hangs = () => new Promise<void>(() => undefined)

  it('gives up on a send that hangs and still sends to the others', async () => {
    const timeout = quickTimeout()
    const reached: string[] = []
    await post(
      hooks({
        send: (message) => {
          if (message.to === 'a@example.com') return hangs()
          reached.push(message.to)
          return Promise.resolve()
        },
      }),
      body,
    )
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(reached).toEqual(['bad@example.com', 'b@example.com'])
    expect((await first()).email_status).toBe('sent')
  })

  it('is left failed, for the nightly job, when every send hangs', async () => {
    quickTimeout()
    expect((await post(hooks({ send: hangs }), body)).status).toBe(200)
    expect((await first()).email_status).toBe('failed')
  })
})

describe('a notification that reaches nobody', () => {
  /** What the visitor typed: none of it may reach the error report or the logs. */
  const typed = ['Jón', 'jon@example.com', '555 0100', 'Vantar hellulögn']
  const everything = (value: unknown) => inspect(value, { depth: 6 })

  /** A send whose error quotes the enquiry, as a careless library could. */
  const leaky = (message: OutgoingEmail) =>
    Promise.reject(
      Object.assign(new Error(`rejected ${message.replyTo}: ${message.text}`), {
        code: 'E_SEND_FAILED',
      }),
    )

  function setup(overrides: Partial<EnquiryHooks>) {
    const reportError = vi.fn<(error: unknown) => void>()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const api = createCmsApi(cms, { enquiries: hooks(overrides), reportError })
    const submit = async () => {
      const res = await api.request('/enquiries', submission(body), bindings(), executionCtx)
      await settle()
      return res
    }
    return { reportError, errors, submit }
  }

  it('is reported with its code and nothing the visitor typed', async () => {
    const { reportError, errors, submit } = setup({ send: leaky })
    expect((await submit()).status).toBe(200)
    expect((await first()).email_status).toBe('failed')
    expect(reportError).toHaveBeenCalledOnce()
    const reported = reportError.mock.calls[0]?.[0]
    expect(reported).toEqual(new Error('Enquiry email failed (E_SEND_FAILED)'))
    for (const value of typed) {
      expect(everything(reported)).not.toContain(value)
      expect(everything(errors.mock.calls)).not.toContain(value)
    }
  })

  it('is reported when the site’s email builder throws, without what it threw', async () => {
    const { reportError, errors, submit } = setup({
      mail: (row) => Promise.reject(new Error(`cannot render ${row.message} for ${row.email}`)),
    })
    expect((await submit()).status).toBe(200)
    expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error('Enquiry email failed (Error)'))
    for (const value of typed) {
      expect(everything(reportError.mock.calls)).not.toContain(value)
      expect(everything(errors.mock.calls)).not.toContain(value)
    }
  })

  it('is reported when there is nobody to send to', async () => {
    const { reportError, submit } = setup({ recipients: () => Promise.resolve([]) })
    await submit()
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
      new Error('Enquiry email failed (no-recipients)'),
    )
  })

  it('is reported by the nightly retry too, and not when the retry works', async () => {
    const { reportError, submit } = setup({ send: leaky })
    await submit()
    reportError.mockClear()
    const env = { DB: db.d1, MEDIA: db.r2, ENQUIRY_FROM: 'F <f@mail.example.com>' }

    await runEnquiryJobs(env, hooks({ send: leaky }), { reportError })
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
      new Error('Enquiry email failed (E_SEND_FAILED)'),
    )
    expect((await first()).email_status).toBe('failed')

    reportError.mockClear()
    await runEnquiryJobs(env, hooks(), { reportError })
    expect(reportError).not.toHaveBeenCalled()
    expect((await first()).email_status).toBe('sent')
  })

  it('still gets its status written when the error hook itself throws', async () => {
    const { reportError, submit } = setup({ send: leaky })
    reportError.mockImplementation(() => {
      throw new Error('Sentry is down')
    })
    expect((await submit()).status).toBe(200)
    expect(reportError).toHaveBeenCalledOnce()
    expect((await first()).email_status).toBe('failed')
  })

  it('logs where a site hook threw, so a bug can be found', async () => {
    const { errors, submit } = setup({ mail: () => Promise.reject(new TypeError('x')) })
    await submit()
    const logged = everything(errors.mock.calls)
    expect(logged).toContain('Enquiry email threw')
    expect(logged).toMatch(/\bat /)
  })

  it('is not reported while another recipient got it, or when it is sent', async () => {
    const { reportError, submit } = setup({})
    await submit()
    expect((await first()).email_status).toBe('sent')
    expect(reportError).not.toHaveBeenCalled()
  })

  it('is reported when the claim itself fails, and the row stays pending', async () => {
    const reportError = vi.fn<(error: unknown) => void>()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const flaky = {
      prepare: (sql: string) => {
        if (sql.startsWith('update "enquiries"')) throw new Error('D1_ERROR: lost')
        return db.d1.prepare(sql)
      },
    } as unknown as D1Database
    const api = createCmsApi(cms, { enquiries: hooks(), reportError })
    const res = await api.request(
      '/enquiries',
      submission(body),
      { ...bindings(), DB: flaky },
      executionCtx,
    )
    await settle()
    expect(res.status).toBe(200)
    expect((await first()).email_status).toBe('pending')
    expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error('Enquiry email not sent (Error)'))
  })
})

// ---------- photos, links and retention (#45) ----------

const jpeg = (extra = 0) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(20 + extra).fill(1)])

/**
 * Miniflare's Node proxy can't take a request stream whose length it doesn't know (the Worker
 * can), so the test bucket reads the body first.
 */
const bucket = {
  put: async (key: string, value: unknown, options?: R2PutOptions) =>
    db.r2.put(
      key,
      value instanceof ReadableStream ? await new Response(value).arrayBuffer() : (value as string),
      options,
    ),
  get: (key: string, options?: R2GetOptions) => db.r2.get(key, options),
  list: (options?: R2ListOptions) => db.r2.list(options),
  delete: (keys: string | string[]) => db.r2.delete(keys),
} as unknown as R2Bucket

/** The test app is mounted at the root, the site mounts it at /api/cms. */
const local = (url: URL) => url.pathname.replace('/api/cms', '') + url.search

function app(h: EnquiryHooks, env: Record<string, unknown> = {}) {
  const api = createCmsApi(cms, { enquiries: h })
  return async (path: string, init?: RequestInit) => {
    const res = await api.request(
      path,
      init,
      { ...bindings(), MEDIA: bucket, ...env },
      executionCtx,
    )
    await settle()
    return res
  }
}

async function begin(call: ReturnType<typeof app>, photos = 3) {
  const res = await call('/enquiries', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, photos }),
  })
  expect(res.status).toBe(200)
  return await res.json<{ uploads: string[]; finish: string }>()
}

async function idOf() {
  const [row] = await db.d1
    .prepare('select id from enquiries')
    .all<{ id: string }>()
    .then((r) => r.results)
  return row?.id ?? ''
}

function put(
  call: ReturnType<typeof app>,
  id: string,
  n: number,
  kind: string,
  token: string,
  bytes: Uint8Array,
  type = 'image/jpeg',
) {
  return call(`/enquiries/${id}/photos/${String(n)}/${kind}?t=${encodeURIComponent(token)}`, {
    method: 'PUT',
    headers: { 'content-type': type, 'content-length': String(bytes.length) },
    body: bytes as Uint8Array<ArrayBuffer>,
  })
}

describe('photos', () => {
  it('holds the email until the finish call, then links every photo that arrived', async () => {
    const call = app(hooks())
    const { uploads, finish } = await begin(call)
    const id = await idOf()
    expect(uploads).toHaveLength(3)
    expect(sent).toEqual([])
    expect((await first()).email_status).toBe('pending')

    for (const n of [0, 1]) {
      expect((await put(call, id, n, 'full', uploads[n] ?? '', jpeg(n))).status).toBe(200)
      expect((await put(call, id, n, 'thumb', uploads[n] ?? '', jpeg())).status).toBe(200)
    }
    // Photo 2 never arrives; the email goes out with the other two.
    expect(
      (await call(`/enquiries/${id}/finish?t=${encodeURIComponent(finish)}`, { method: 'POST' }))
        .status,
    ).toBe(200)
    expect((await first()).email_status).toBe('sent')
    expect(sent.map((m) => m.to)).toEqual(['a@example.com', 'b@example.com'])

    const links = (sent[0]?.text ?? '')
      .split('\n')
      .filter((l) => l.startsWith('http') || l.startsWith('https'))
    expect(links).toHaveLength(2 + 1)
    const photo = await call(local(new URL(links[0] ?? '')))
    expect(photo.status).toBe(200)
    expect(photo.headers.get('content-type')).toBe('image/jpeg')
    expect(photo.headers.get('cache-control')).toBe('private, no-store')
    expect(photo.headers.get('x-robots-tag')).toContain('noindex')
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(jpeg(0))

    // A second finish (or the nightly job) doesn't send again.
    await call(`/enquiries/${id}/finish?t=${encodeURIComponent(finish)}`, { method: 'POST' })
    expect(sent).toHaveLength(2)
  })

  it('refuses a bad token, a wrong photo number, a wrong type, a size lie and non-JPEG bytes', async () => {
    const call = app(hooks())
    const { uploads } = await begin(call, 1)
    const id = await idOf()
    const token = uploads[0] ?? ''
    expect((await put(call, id, 0, 'full', 'x.y', jpeg())).status).toBe(403)
    expect((await put(call, id, 1, 'full', token, jpeg())).status).toBe(403)
    expect((await put(call, id, 0, 'full', token, jpeg(), 'text/html')).status).toBe(415)
    expect((await put(call, id, 0, 'full', token, new Uint8Array(20).fill(7))).status).toBe(415)
    expect(
      (await put(call, id, 0, 'thumb', token, new Uint8Array(300 * 1024).fill(0xff))).status,
    ).toBe(413)
    expect((await db.r2.list({ prefix: 'enquiries/' })).objects).toEqual([])
  })

  it('refuses links with a wrong or missing signature', async () => {
    const call = app(hooks())
    const { uploads } = await begin(call, 1)
    const id = await idOf()
    await put(call, id, 0, 'full', uploads[0] ?? '', jpeg())
    expect((await call(`/enquiries/${id}/photos/0/full`)).status).toBe(404)
    expect((await call(`/enquiries/${id}/photos/0/full?sig=abc`)).status).toBe(404)
    expect((await call(`/enquiries/${id}/job?sig=abc`)).status).toBe(404)
  })

  it('takes no photo after the email went out', async () => {
    const call = app(hooks())
    const { uploads, finish } = await begin(call, 1)
    const id = await idOf()
    await call(`/enquiries/${id}/finish?t=${encodeURIComponent(finish)}`, { method: 'POST' })
    expect((await put(call, id, 0, 'full', uploads[0] ?? '', jpeg())).status).toBe(409)
  })

  it('saves and emails the text, but takes no photos, when ENQUIRY_SECRET is missing', async () => {
    const call = app(hooks(), { ENQUIRY_SECRET: undefined, ENVIRONMENT: 'production' })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { uploads } = await begin(call, 2)
    expect(uploads).toEqual([])
    expect((await first()).email_status).toBe('sent')
  })
})

describe('a D1 error after the enquiry is saved', () => {
  it('still answers ok, leaves the row pending and lets the nightly job send it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // The claim (an UPDATE of the enquiry) fails as if the connection dropped.
    const flaky = {
      prepare: (sql: string) => {
        if (sql.startsWith('update "enquiries"'))
          throw new Error('D1_ERROR: Network connection lost')
        return db.d1.prepare(sql)
      },
    } as unknown as D1Database
    const res = await app(hooks(), { DB: flaky })('/enquiries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect(res.status).toBe(200)
    expect((await first()).email_status).toBe('pending')
    expect(sent).toEqual([])

    // Two hours later the nightly job sends what is waiting.
    const later = new Date(Date.now() + 3 * 60 * 60 * 1000)
    await runEnquiryJobs(
      { DB: db.d1, MEDIA: db.r2, ENQUIRY_FROM: 'F <f@mail.example.com>' },
      hooks(),
      { now: later },
    )
    expect((await first()).email_status).toBe('sent')
  })
})

describe('Merkja sem verk', () => {
  async function jobLink() {
    const call = app(hooks())
    const { finish } = await begin(call, 1)
    const id = await idOf()
    await call(`/enquiries/${id}/finish?t=${encodeURIComponent(finish)}`, { method: 'POST' })
    const link = (sent[0]?.text ?? '').split('\n').find((l) => l.includes('/job?'))
    const url = new URL(link ?? '')
    return { call, id, path: local(url) }
  }
  const jobAt = (id: string) =>
    db.d1
      .prepare('select job_at from enquiries where id = ?')
      .bind(id)
      .first<{ job_at: number | null }>()

  it('asks first (GET) and marks on the button (POST), keeping the first date', async () => {
    const { call, id, path } = await jobLink()
    const page = await call(path)
    expect(await page.text()).toContain('job confirm')
    expect((await jobAt(id))?.job_at).toBeNull()

    expect(await (await call(path, { method: 'POST' })).text()).toContain('job done')
    const marked = (await jobAt(id))?.job_at
    expect(marked).not.toBeNull()
    await call(path, { method: 'POST' })
    expect((await jobAt(id))?.job_at).toBe(marked)
  })
})

describe('nightly job', () => {
  const full = (id: string) => `enquiries/${id}/0.full`
  const insert = async (
    id: string,
    createdAt: number,
    extra: { job_at?: number; status?: string } = {},
  ) => {
    await db.d1
      .prepare(
        'insert into enquiries (id, name, email, message, locale, email_status, created_at, job_at, origin) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        id,
        'N',
        'n@example.com',
        'm',
        'is',
        extra.status ?? 'sent',
        createdAt,
        extra.job_at ?? null,
        'https://example.com',
      )
      .run()
    await db.r2.put(full(id), jpeg(), { httpMetadata: { contentType: 'image/jpeg' } })
  }
  const ids = () =>
    db.d1
      .prepare('select id from enquiries order by id')
      .all<{ id: string }>()
      .then((r) => r.results.map((x) => x.id))
  const now = new Date('2026-12-04T03:00:00Z')
  const days = (n: number) => now.getTime() - n * 24 * 60 * 60 * 1000

  it('deletes an enquiry and its photos after 12 months, and a job 4 years after marking', async () => {
    await insert('00000000-0000-4000-8000-000000000001', days(400)) // unmarked, expired
    await insert('00000000-0000-4000-8000-000000000002', days(300)) // unmarked, kept
    await insert('00000000-0000-4000-8000-000000000003', days(900), { job_at: days(100) }) // job, kept
    await insert('00000000-0000-4000-8000-000000000004', days(2000), { job_at: days(1500) }) // job, expired
    await runEnquiryJobs({ DB: db.d1, MEDIA: db.r2 }, hooks(), { now })
    expect(await ids()).toEqual([
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    ])
    expect((await db.r2.list({ prefix: 'enquiries/' })).objects.map((o) => o.key)).toEqual([
      full('00000000-0000-4000-8000-000000000002'),
      full('00000000-0000-4000-8000-000000000003'),
    ])
  })

  it('sends a stale pending enquiry with what arrived, and retries a failed one', async () => {
    await insert('00000000-0000-4000-8000-000000000005', days(1), { status: 'pending' })
    await insert('00000000-0000-4000-8000-000000000006', days(2), { status: 'failed' })
    await insert('00000000-0000-4000-8000-000000000007', now.getTime() - 60_000, {
      status: 'pending',
    })
    await runEnquiryJobs(
      {
        DB: db.d1,
        MEDIA: db.r2,
        ENQUIRY_SECRET: 'test-secret',
        ENQUIRY_FROM: 'F <f@mail.example.com>',
      },
      hooks(),
      { now },
    )
    const statuses = await db.d1
      .prepare('select id, email_status from enquiries order by id')
      .all<{ id: string; email_status: string }>()
    expect(statuses.results.map((r) => r.email_status)).toEqual(['sent', 'sent', 'pending'])
    expect(sent.some((m) => m.text.includes('/photos/0/full?sig='))).toBe(true)
  })

  it('deletes on request through the admin route', async () => {
    await insert('00000000-0000-4000-8000-000000000008', days(1))
    const call = app(hooks(), { ENVIRONMENT: 'development' })
    expect(
      (await call('/admin/enquiries/00000000-0000-4000-8000-000000000008', { method: 'DELETE' }))
        .status,
    ).toBe(200)
    expect(await ids()).toEqual([])
    expect((await db.r2.list({ prefix: 'enquiries/' })).objects).toEqual([])
  })
})
