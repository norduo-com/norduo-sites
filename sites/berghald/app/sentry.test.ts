import { describe, expect, it } from 'vitest'

import { scrubEvent } from './sentry'

describe('scrubEvent', () => {
  it('takes an invite link’s token out of every address', () => {
    const event = scrubEvent({
      transaction: 'GET /bod/abc123.data',
      request: { url: 'https://example.is/bod/abc123' },
      breadcrumbs: [
        { message: 'no page at /BOD/abc123' },
        { message: 'no page at /%62o%44/abc123' },
        { data: { url: 'https://example.is/bod/abc123/x', status_code: 500 } },
      ],
    })
    expect(event).toEqual({
      transaction: 'GET /bod/[token].data',
      request: { url: 'https://example.is/bod/[token]' },
      breadcrumbs: [
        { message: 'no page at /bod/[token]' },
        { message: 'no page at /bod/[token]' },
        { data: { url: 'https://example.is/bod/[token]/x', status_code: 500 } },
      ],
    })
  })

  it('drops bodies, cookies, user, query and all but harmless headers', () => {
    const event = scrubEvent({
      user: { ip_address: '1.2.3.4' },
      request: {
        url: 'https://example.is/api/cms/enquiries',
        data: '{"email":"a@b.is"}',
        cookies: { CF_Authorization: 'x' },
        query_string: 'email=a@b.is',
        headers: {
          'User-Agent': 'Mozilla',
          'cf-connecting-ip': '1.2.3.4',
          'x-forwarded-for': '1.2.3.4',
          'cf-access-jwt-assertion': 'jwt',
          cookie: 'a=b',
        },
      },
    })
    expect(event).toEqual({
      request: {
        url: 'https://example.is/api/cms/enquiries',
        headers: { 'User-Agent': 'Mozilla' },
      },
    })
  })
})
