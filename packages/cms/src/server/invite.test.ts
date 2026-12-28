import { afterEach, describe, expect, it, vi } from 'vitest'

import { readInvite, requestNewInvite } from './invite'

const token = 'a1'.repeat(16)

function billing(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(answer()))
  return { fetch, binding: { fetch } as unknown as Fetcher }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the calls behind an invite link', () => {
  it('asks billing about this site’s link, and gives up after a while', async () => {
    const { fetch, binding } = billing(() => Response.json({ state: 'expired' }))

    expect(await readInvite({ billing: binding, siteId: 'a site', token })).toEqual({
      state: 'expired',
    })
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `https://billing/sites/a%20site/invites/${token}`,
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) as AbortSignal }),
    )
  })

  it('asks for a new link with a POST', async () => {
    const { fetch, binding } = billing(() => Response.json({ state: 'sent', email: 'a@b.is' }))

    expect(await requestNewInvite({ billing: binding, siteId: 's', token })).toEqual({
      state: 'sent',
      email: 'a@b.is',
    })
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `https://billing/sites/s/invites/${token}/renew`,
      expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) as AbortSignal }),
    )
  })

  it.each(['', 'abc', `${token}0`, token.toUpperCase(), '../../billing'])(
    'calls a link ending in %o broken without asking billing',
    async (bad) => {
      const { fetch, binding } = billing(() => Response.json({ state: 'valid' }))
      const request = { billing: binding, siteId: 's', token: bad }

      expect(await readInvite(request)).toEqual({ state: 'invalid' })
      expect(await requestNewInvite(request)).toEqual({ state: 'invalid' })
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('says when billing fails, without logging the token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const reportError = vi.fn()
    const { binding } = billing(() => Promise.reject(new Error(`no route to /invites/${token}`)))
    const request = { billing: binding, siteId: 's', token, reportError }

    expect(await readInvite(request)).toBeNull()
    expect(await requestNewInvite(request)).toEqual({ state: 'failed' })
    expect(reportError).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith('billing', 'no route to /invites/[token]')
  })

  it('treats an error answer as a failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { binding } = billing(() => new Response('nope', { status: 500 }))

    expect(await readInvite({ billing: binding, siteId: 's', token })).toBeNull()
  })
})
