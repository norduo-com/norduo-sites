import { describe, expect, it } from 'vitest'

import { filterServices } from './project-filters'

const service = (slug: string, name: string | undefined, showProjects: unknown) => ({
  slug,
  data: { name, showProjects },
})

describe('the services Verkefni can be filtered by', () => {
  const projects = [{ data: { services: ['a', 'b', 'c', 'd'] } }, { data: {} }]

  it('keeps a named service with "Sjá verkefni" on and a project', () => {
    expect(filterServices([service('a', 'Hellulögn', 1)], projects).map((s) => s.slug)).toEqual([
      'a',
    ])
  })

  it('leaves out a service with the toggle off, no project, or no real name', () => {
    const services = [
      service('a', 'Hellulögn', 0),
      service('e', 'Hleðsla', 1),
      service('b', '', 1),
      service('c', '[Heiti þjónustu]', 1),
      service('d', undefined, 1),
    ]
    expect(filterServices(services, projects)).toEqual([])
  })
})
