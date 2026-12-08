import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { text } from '../fields'
import { testDatabase } from '../test/d1'
import type { OutgoingEmail } from './enquiries'
import { createCmsApi, type EnquiryHooks } from './index'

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
    mail: (row) =>
      Promise.resolve({ subject: `Fyrirspurn – ${row.name}`, text: row.message, html: '<p></p>' }),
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

function post(h: EnquiryHooks, payload: unknown, env: Record<string, unknown> = {}) {
  const app = createCmsApi(cms, { enquiries: h })
  return app.request(
    '/enquiries',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'content-type': 'application/json' },
    },
    { DB: db.d1, ENQUIRY_FROM: 'Berghald <f@mail.example.com>', ...env },
  )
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

  it('is not mounted without the site hooks', async () => {
    const res = await createCmsApi(cms).request('/enquiries', { method: 'POST' }, { DB: db.d1 })
    expect(res.status).toBe(404)
  })
})
