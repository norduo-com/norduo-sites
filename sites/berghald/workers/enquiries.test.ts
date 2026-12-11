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
const env = { DB: undefined as unknown as D1Database, MEDIA: undefined as unknown as R2Bucket }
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
        origin: 'https://example.com',
        jobAt: null,
        unverified: false,
      },
      env,
      { photos: [] },
    )
    expect(mail.subject).toBe('Fyrirspurn: Hellulögn – Jón <script>')
    expect(mail.text).toContain('Sent á ensku')
    expect(mail.text).toContain('Áætluð stærð (m²): 40')
    expect(mail.text).toContain('Staðsetning: Garðabær')
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).not.toContain('<img')
    expect(mail.html).toContain('&lt;script&gt;')
  })

  it('shows each photo as a thumbnail linking to it, or as a text link, and the job link', async () => {
    const mail = await enquiryHooks.mail(
      {
        id: '1',
        name: 'Jón',
        email: 'jon@example.com',
        phone: null,
        service: null,
        message: 'x',
        locale: 'is',
        answers: null,
        emailStatus: 'pending',
        createdAt: new Date(),
        emailedAt: null,
        origin: 'https://example.com',
        jobAt: null,
        unverified: false,
      },
      env,
      {
        photos: [
          {
            n: 0,
            type: 'image/jpeg',
            full: 'https://e.test/p/0/full?sig=a',
            thumb: 'https://e.test/p/0/thumb?sig=b',
          },
          { n: 1, type: 'image/heic', full: 'https://e.test/p/1/full?sig=c' },
        ],
        job: 'https://e.test/p/job?sig=d',
      },
    )
    expect(mail.html).toContain(
      '<a href="https://e.test/p/0/full?sig=a"><img src="https://e.test/p/0/thumb?sig=b"',
    )
    expect(mail.html).toContain('<a href="https://e.test/p/1/full?sig=c">Mynd 2</a>')
    expect(mail.html).toContain('>Merkja sem verk</a>')
    expect(mail.text).toContain('Mynd 1: https://e.test/p/0/full?sig=a')
    expect(mail.text).toContain('Merkja sem verk: https://e.test/p/job?sig=d')
  })

  it('says so when the enquiry is unverified, and only then', async () => {
    const row = {
      id: '1',
      name: 'Jón',
      email: 'jon@example.com',
      phone: null,
      service: null,
      message: 'x',
      locale: 'is',
      answers: null,
      emailStatus: 'pending' as const,
      createdAt: new Date(),
      emailedAt: null,
      origin: 'https://example.com',
      jobAt: null,
      unverified: true,
    }
    const marked = await enquiryHooks.mail(row, env, { photos: [] })
    expect(marked.text).toContain('Óstaðfest')
    expect(marked.html).toContain('Óstaðfest')
    const checked = await enquiryHooks.mail({ ...row, unverified: false }, env, { photos: [] })
    expect(checked.text).not.toContain('Óstaðfest')
    expect(checked.html).not.toContain('Óstaðfest')
  })

  it('writes the job page in Icelandic', async () => {
    expect(await enquiryHooks.jobPage('confirm', env)).toMatchObject({
      lang: 'is',
      button: 'Merkja sem verk',
    })
    expect((await enquiryHooks.jobPage('done', env)).button).toBeUndefined()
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
        origin: 'https://example.com',
        jobAt: null,
        unverified: false,
      },
      env,
      { photos: [] },
    )
    expect(mail.subject).not.toMatch(/[\r\n]/)
  })
})
