import { clean } from './structured-data'

/**
 * The services Verkefni can be filtered by: those with a name, "Sjá verkefni" on and at least
 * one published project. Each has a page of its own at `<Verkefni>/thjonusta/<slug>`.
 */
export function filterServices<
  S extends { data: { name?: string | undefined; showProjects?: unknown } },
>(
  services: readonly (S & { slug: string })[],
  projects: readonly { data: { services?: readonly string[] | undefined } }[],
) {
  // A toggle comes back from SQLite as 1 or 0.
  return services.filter(
    (s) =>
      clean(s.data.name) !== undefined &&
      Boolean(s.data.showProjects) &&
      projects.some((p) => p.data.services?.includes(s.slug)),
  )
}
