import { pagePaths } from '@norduo/cms'
import { index, layout, route, type RouteConfig } from '@react-router/dev/routes'

import cms from '../cms.config'

/** Pages with their own screen; the rest show their header until theirs is built. */
const FILES: Partial<Record<string, string>> = {
  home: 'routes/home.tsx',
  services: 'routes/services.tsx',
  projects: 'routes/projects.tsx',
  about: 'routes/about.tsx',
}

/**
 * Routes under a page's path, with the shared document slug after it (docs/architecture.md §6):
 * a project, and the project list filtered by a service. The filter is in the path, not the
 * query, because the edge cache drops query params it doesn't know.
 */
const BELOW: Partial<Record<string, readonly { path: string; file: string; id: string }[]>> = {
  projects: [
    { path: ':slug', file: 'routes/project.tsx', id: 'project' },
    { path: 'thjonusta/:service', file: 'routes/projects.tsx', id: 'projects.service' },
  ],
}

/**
 * Every page in every locale, from the paths in cms.config.ts: Icelandic at the root,
 * English under /en. Route ids are "<page>.<locale>".
 */
const pages = pagePaths(cms).flatMap(({ name, paths }) =>
  Object.entries(paths).flatMap(([locale, path]) => {
    const file = FILES[name] ?? 'routes/page.tsx'
    const id = `${name}.${locale}`
    const below = (BELOW[name] ?? []).map((r) =>
      route(`${path.slice(1)}/${r.path}`, r.file, { id: `${r.id}.${locale}` }),
    )
    return [path === '/' ? index(file, { id }) : route(path.slice(1), file, { id }), ...below]
  }),
)

export default [
  // The catch-all is last, so any path that isn't a page shows the 404 page inside the shell.
  layout('routes/layout.tsx', [...pages, route('*', 'routes/not-found.tsx')]),
  route('sitemap.xml', 'routes/sitemap.ts'),
  route('llms.txt', 'routes/llms.ts'),
  route('vefstjorn/*', 'routes/vefstjorn.tsx'),
  // The link in an invite email.
  route('bod/:token', 'routes/bod.tsx'),
] satisfies RouteConfig
