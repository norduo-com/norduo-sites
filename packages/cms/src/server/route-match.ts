import { matchRoutes } from 'react-router'

/**
 * Whether React Router's server takes this URL pathname to one of these route patterns (e.g.
 * `vefstjorn/*`). The matching is the router's own, so it can't differ in how it reads
 * escapes, letter case or trailing slashes. Any check on a request path goes through here.
 */
export function matchesRoute(pathname: string, patterns: readonly string[]): boolean {
  // The one step the router's server takes before matching and doesn't export
  // (`getNormalizedPath`): a data request is matched as its page.
  const page = pathname.replace(pathname.endsWith('/_.data') ? /_\.data$/ : /\.data$/, '')
  return (
    matchRoutes(
      patterns.map((path) => ({ path })),
      { pathname: page },
    ) !== null
  )
}
