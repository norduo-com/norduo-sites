import { data } from 'react-router'

/** A loader's deliberate 404: the route's ErrorBoundary shows the not-found page. */
export function notFound(): never {
  // React Router's way to end a loader with a status; it isn't an Error, so Sentry skips it.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw data(null, { status: 404 })
}
