/* Reads from billing, through this app's own Worker. */
import { createContext, useContext, useEffect, useState } from 'react'

/** Cloudflare Access no longer knows who this is. */
export class SignInExpired extends Error {}
export class NotFound extends Error {}

const TIMEOUT_MS = 15_000

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const res = await fetch(`/api/${path}`, {
    headers: { accept: 'application/json' },
    // Once the session is over Access answers with a redirect to its login, on another
    // origin. Followed, it would just look like a failed request.
    redirect: 'manual',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (res.type === 'opaqueredirect' || res.status === 401) throw new SignInExpired()
  if (res.status === 404) throw new NotFound()
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`)
  return res.json<T>()
}

/** Tells the whole app that the sign-in has run out. */
export const ExpiredContext = createContext<() => void>(() => undefined)

export type Load<T> =
  | { state: 'loading' }
  | { state: 'ok'; data: T }
  | { state: 'error' }
  | { state: 'expired' }
  | { state: 'missing' }

export function useLoad<T>(path: string): { load: Load<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; load: Load<T> }>()
  const expire = useContext(ExpiredContext)
  // What a result is for, so another page's data is never drawn while this one loads.
  const key = `${path}#${String(attempt)}`

  useEffect(() => {
    const abort = new AbortController()
    getJson<T>(path, abort.signal).then(
      (data) => {
        setResult({ key, load: { state: 'ok', data } })
      },
      (error: unknown) => {
        if (abort.signal.aborted) return
        if (error instanceof SignInExpired) expire()
        else if (!(error instanceof NotFound)) {
          console.warn('load', error instanceof Error ? error.message : 'Error')
        }
        const state =
          error instanceof SignInExpired
            ? 'expired'
            : error instanceof NotFound
              ? 'missing'
              : 'error'
        setResult({ key, load: { state } })
      },
    )
    return () => {
      abort.abort()
    }
  }, [path, key, expire])

  return {
    load: result?.key === key ? result.load : { state: 'loading' },
    retry: () => {
      setAttempt((n) => n + 1)
    },
  }
}
