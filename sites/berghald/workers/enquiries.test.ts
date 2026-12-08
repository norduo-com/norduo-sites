import { describe, expect, it, vi } from 'vitest'

vi.mock('@norduo/cms/server', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listPublished: () =>
    Promise.resolve([
      { slug: 'hellulogn', data: { name: 'Hellulögn', questions: 'garden' } },
      { slug: 'kranabill', data: { name: 'Kranabíll', questions: 'crane' } },
    ]),
  getSingleton: () =>
    Promise.resolve({ enquiriesTo: [{ email: 'verk@example.com' }, { email: '' }] }),
}))

const { enquiryHooks } = await import('./enquiries')

// The hooks only pass `DB` on to the (mocked) readers.
const env = { DB: undefined as unknown as D1Database }
const form = {
  name: 'Jón',
  email: 'jon@example.com',
  message: 'Halló',
  locale: 'en',
  answers: { location: 'Garðabær', area: '40', count: '9' },
}

describe('Berghald enquiry hooks', () => {
  it('accept a published service and keep only its question set’s answers', async () => {
    expect(await enquiryHooks.check({ ...form, service: 'hellulogn' }, env)).toEqual({
      service: 'hellulogn',
      answers: { location: 'Garðabær', area: '40' },
    })
    expect(await enquiryHooks.check(form, env)).toEqual({
      service: undefined,
      answers: { location: 'Garðabær' },
    })
  })

  it('refuse a service that is not published', async () => {
    expect(await enquiryHooks.check({ ...form, service: 'leyndo' }, env)).toBeNull()
  })

  it('send to the addresses in settings, skipping empty ones', async () => {
    expect(await enquiryHooks.recipients(env)).toEqual(['verk@example.com'])
  })

  it('write the email in Icelandic, state the form’s language and escape every answer', async () => {
    const mail = await enquiryHooks.mail(
      {
        id: '1',
        name: 'Jón <script>',
        email: 'jon@example.com',
        phone: null,
        service: 'hellulogn',
        message: 'Lína 1\nLína 2 <img src=x>',
        locale: 'en',
        answers: { location: 'Garðabær', area: '40' },
        emailStatus: 'pending',
        createdAt: new Date(),
        emailedAt: null,
      },
      env,
    )
    expect(mail.subject).toBe('Fyrirspurn: Hellulögn – Jón <script>')
    expect(mail.text).toContain('Sent á ensku')
    expect(mail.text).toContain('Áætluð stærð (m²): 40')
    expect(mail.text).toContain('Staðsetning: Garðabær')
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).not.toContain('<img')
    expect(mail.html).toContain('&lt;script&gt;')
  })

  it('keeps a newline out of the subject', async () => {
    const mail = await enquiryHooks.mail(
      {
        id: '1',
        name: 'A\r\nBcc: x@evil.test',
        email: 'a@example.com',
        phone: null,
        service: null,
        message: 'x',
        locale: 'is',
        answers: null,
        emailStatus: 'pending',
        createdAt: new Date(),
        emailedAt: null,
      },
      env,
    )
    expect(mail.subject).not.toMatch(/[\r\n]/)
  })
})
