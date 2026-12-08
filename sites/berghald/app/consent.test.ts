import { beforeEach, describe, expect, it, vi } from 'vitest'

import { consentCookie, parseConsent } from './consent'

describe('the consent cookie', () => {
  it('reads the choice among other cookies', () => {
    expect(parseConsent('a=b; berghald_samthykki=all; _ga=GA1.1.1')).toEqual({ statistics: true })
    expect(parseConsent('berghald_samthykki=necessary')).toEqual({ statistics: false })
  })

  it('is no choice when absent or unrecognised', () => {
    expect(parseConsent('')).toBeNull()
    expect(parseConsent('a=b; x_berghald_samthykki=all')).toBeNull()
    expect(parseConsent('berghald_samthykki=maybe')).toBeNull()
  })

  it('is written for 12 months, site-wide, and Secure on https', () => {
    expect(consentCookie({ statistics: true }, true)).toBe(
      'berghald_samthykki=all; Max-Age=31536000; Path=/; SameSite=Lax; Secure',
    )
    expect(consentCookie({ statistics: false }, false)).toBe(
      'berghald_samthykki=necessary; Max-Age=31536000; Path=/; SameSite=Lax',
    )
  })
})

describe('Google Analytics', () => {
  beforeEach(() => {
    vi.resetModules()
    delete window.dataLayer
    delete window.gtag
    document.head.innerHTML = ''
  })

  const scripts = () => document.head.querySelectorAll('script[src*="googletagmanager"]')

  it('loads nothing without a measurement ID or with a malformed one', async () => {
    const { startAnalytics } = await import('./consent')
    startAnalytics(undefined)
    startAnalytics('G-ABC123"><script>')
    expect(scripts()).toHaveLength(0)
    expect(window.dataLayer).toBeUndefined()
  })

  it('denies everything by default, grants analytics only, and loads the script once', async () => {
    const { startAnalytics } = await import('./consent')
    startAnalytics('G-TEST1234')
    startAnalytics('G-TEST1234')
    expect(scripts()).toHaveLength(1)
    expect(scripts()[0]?.getAttribute('src')).toBe(
      'https://www.googletagmanager.com/gtag/js?id=G-TEST1234',
    )
    // gtag.js only understands `arguments` objects on the data layer, not arrays.
    const layer = (window.dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>))
    expect(layer[0]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ])
    expect(Object.prototype.toString.call(window.dataLayer?.[0])).toBe('[object Arguments]')
    expect(layer.at(-1)).toEqual(['consent', 'update', { analytics_storage: 'granted' }])
  })

  it('grants analytics storage before config, so the first page_view isn’t cookieless', async () => {
    const { startAnalytics } = await import('./consent')
    startAnalytics('G-TEST1234')
    const layer = (window.dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>))
    expect(layer.map((e) => (e[0] === 'consent' ? `consent ${String(e[1])}` : e[0]))).toEqual([
      'consent default',
      'consent update',
      'js',
      'config',
    ])
    expect(layer[1]).toEqual(['consent', 'update', { analytics_storage: 'granted' }])
  })

  it('withdrawing denies storage and removes the _ga cookies', async () => {
    const { startAnalytics, stopAnalytics } = await import('./consent')
    document.cookie = '_ga=GA1.1.1; Path=/'
    document.cookie = '_ga_TEST1234=GS2.1.1; Path=/'
    document.cookie = 'berghald_samthykki=all; Path=/'
    startAnalytics('G-TEST1234')
    stopAnalytics('G-TEST1234')
    const layer = (window.dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>))
    expect(layer.at(-1)).toEqual(['consent', 'update', { analytics_storage: 'denied' }])
    expect(document.cookie).toBe('berghald_samthykki=all')
  })
})
