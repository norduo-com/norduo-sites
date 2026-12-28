/**
 * Sentry settings shared by the Worker and Vefstjórn's browser bundle.
 * No personal data goes to Sentry: no IPs, cookies or user, no request bodies (form data),
 * no query strings and only a few harmless request headers (decided in issue #14).
 */

import { INVITE_SEGMENT } from './invite-path'

/** Headers kept on an event; everything else (cookies, the Access JWT, client IPs) is dropped. */
const KEPT_HEADERS = new Set(['accept', 'content-type', 'user-agent'])

/** An invite link's token is in its path (`/bod/<token>`): it lets its holder ask for more. */
const INVITE_TOKEN = new RegExp(`/${INVITE_SEGMENT}/[^/?#.\\s]+`, 'gi')
const redact = (text: string) => text.replace(INVITE_TOKEN, '/bod/[token]')

interface ScrubbableEvent {
  transaction?: string
  breadcrumbs?: { message?: string; data?: Record<string, unknown> }[]
  request?: {
    url?: string
    data?: unknown
    cookies?: unknown
    headers?: Record<string, string>
    query_string?: unknown
    env?: unknown
  }
  user?: unknown
}

/** Strips personal data from an event before it is sent. */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  delete event.user
  if (event.transaction) event.transaction = redact(event.transaction)
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = redact(crumb.message)
    for (const [key, value] of Object.entries(crumb.data ?? {})) {
      if (crumb.data && typeof value === 'string') crumb.data[key] = redact(value)
    }
  }
  const request = event.request
  if (request) {
    if (request.url) request.url = redact(request.url)
    delete request.data
    delete request.cookies
    delete request.query_string
    delete request.env
    if (request.headers)
      request.headers = Object.fromEntries(
        Object.entries(request.headers).filter(([name]) => KEPT_HEADERS.has(name.toLowerCase())),
      )
  }
  return event
}

/**
 * Options shared by both SDKs. No DSN turns Sentry off (local dev, e2e).
 * Sentry 11 replaced `sendDefaultPii` with `dataCollection`, whose defaults collect everything,
 * so each category is turned off here; `scrubEvent` is the backstop.
 */
export function sentryOptions(
  dsn: string | undefined,
  environment: string | undefined,
  /** The Worker version id, so an issue points at the deploy that caused it. */
  release: string | undefined,
) {
  return {
    dsn: dsn === '' ? undefined : dsn,
    enabled: Boolean(dsn),
    environment: environment ?? 'development',
    release,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { allow: [...KEPT_HEADERS] },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend: scrubEvent,
  }
}
