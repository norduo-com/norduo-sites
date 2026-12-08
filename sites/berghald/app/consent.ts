/**
 * The visitor's cookie choice and Google Analytics behind it. Client-side only: the choice is
 * read in the browser after hydration, never in a loader, so the HTML (and the edge cache) is
 * the same for everyone. Nothing from Google loads, and no cookie but `berghald_samthykki` is
 * set, until the visitor accepts statistics.
 */

export const CONSENT_COOKIE = 'berghald_samthykki'

/** Fired to open the cookie bar with its settings showing (footer link, cookies page button). */
export const OPEN_EVENT = 'berghald:cookie-settings'

/** The consent cookie lasts 12 months (the cookies page says so). */
const MAX_AGE = 60 * 60 * 24 * 365

export interface Consent {
  /** Google Analytics. There is no marketing category: ad signals stay denied. */
  statistics: boolean
}

const ACCEPTED = 'all'
const NECESSARY = 'necessary'

/** The choice in a `Cookie` header / `document.cookie` string; null when none was made. */
export function parseConsent(cookies: string): Consent | null {
  for (const part of cookies.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0 || part.slice(0, eq).trim() !== CONSENT_COOKIE) continue
    const value = part.slice(eq + 1).trim()
    if (value === ACCEPTED) return { statistics: true }
    if (value === NECESSARY) return { statistics: false }
  }
  return null
}

/** The `document.cookie` assignment that stores a choice. */
export function consentCookie(consent: Consent, secure: boolean): string {
  const value = consent.statistics ? ACCEPTED : NECESSARY
  return `${CONSENT_COOKIE}=${value}; Max-Age=${String(MAX_AGE)}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`
}

export function readConsent(): Consent | null {
  return parseConsent(document.cookie)
}

export function writeConsent(consent: Consent): void {
  document.cookie = consentCookie(consent, location.protocol === 'https:')
}

export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

/** Google Analytics 4 measurement IDs; anything else is ignored rather than put in a URL. */
const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

type Gtag = (...args: unknown[]) => void

/** gtag.js reads `arguments` objects off the data layer; an array of the arguments is ignored. */
function ensureGtag(): Gtag {
  window.dataLayer ??= []
  window.gtag ??= function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments)
  }
  return window.gtag
}

let started = false

/**
 * Turns Google Analytics on: Consent Mode v2 defaults (all denied), then the grant for
 * analytics storage, then `js`/`config` and the script. gtag.js reads the data layer in order,
 * so the grant must come before `config`, or the first page_view goes out cookieless.
 * A bad or missing ID does nothing.
 */
export function startAnalytics(id: string | undefined): void {
  if (!id || !MEASUREMENT_ID.test(id)) return
  const gtag = ensureGtag()
  ;(window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = false
  if (started) {
    // Granted again after a withdrawal.
    gtag('consent', 'update', { analytics_storage: 'granted' })
    return
  }
  started = true
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
  })
  gtag('consent', 'update', { analytics_storage: 'granted' })
  gtag('js', new Date())
  gtag('config', id)
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`
  document.head.appendChild(script)
}

/** Withdraws consent: denies analytics storage and removes the `_ga` cookies. */
export function stopAnalytics(id: string | undefined): void {
  if (started) {
    ensureGtag()('consent', 'update', { analytics_storage: 'denied' })
    if (id) (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = true
  }
  deleteGaCookies()
}

/** `a.b.example.is` → the host and each parent domain, with and without the leading dot. */
function cookieDomains(host: string): string[] {
  const parts = host.split('.')
  const domains: string[] = []
  for (let i = 0; i <= parts.length - 2; i++) {
    const domain = parts.slice(i).join('.')
    domains.push(domain, `.${domain}`)
  }
  return domains
}

/** GA sets `_ga` and `_ga_<ID>` on the parent domain, so every candidate domain is tried. */
function deleteGaCookies(): void {
  const names = document.cookie
    .split(';')
    .map((c) => c.split('=')[0]?.trim() ?? '')
    .filter((name) => name === '_ga' || name.startsWith('_ga_'))
  for (const name of names) {
    document.cookie = `${name}=; Max-Age=0; Path=/`
    for (const domain of cookieDomains(location.hostname)) {
      document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${domain}`
    }
  }
}
