import { describe, expect, it } from 'vitest'

import {
  breadcrumbNode,
  businessId,
  businessNode,
  clean,
  clockTime,
  ldJson,
  openingRows,
  projectListNode,
  projectNode,
  prune,
  serviceNodes,
} from './structured-data'

const origin = 'https://berghald.is'

/** The JSON-LD object inside a meta descriptor. */
const body = (meta: object | undefined) =>
  (meta as Record<string, unknown> | undefined)?.['script:ld+json']

describe('placeholders and empty values', () => {
  it('drops text written as [placeholder] from end to end', () => {
    expect(clean('[Heiti tækis]')).toBeUndefined()
    expect(clean('  [Saga fyrirtækisins kemur hér.] ')).toBeUndefined()
  })

  it('keeps text that only starts with a bracketed prefix, as the e2e translator writes it', () => {
    expect(clean('[en] Nýleg verkefni')).toBe('[en] Nýleg verkefni')
  })

  it('puts text on one line and drops blanks', () => {
    expect(clean('Hellulögn\n  og hleðsla')).toBe('Hellulögn og hleðsla')
    expect(clean('   ')).toBeUndefined()
    expect(clean(undefined)).toBeUndefined()
  })

  it('prunes empty strings, placeholders, empty lists and objects with nothing but a type', () => {
    expect(
      prune({
        '@type': 'Thing',
        name: 'Berghald',
        description: '',
        note: '[Lýsing]',
        tags: ['', '[x]'],
        nested: { '@type': 'Place', name: undefined },
        ref: { '@id': 'https://berghald.is/#business' },
        count: 0,
        flag: false,
      }),
    ).toEqual({
      '@type': 'Thing',
      name: 'Berghald',
      ref: { '@id': 'https://berghald.is/#business' },
      count: 0,
      flag: false,
    })
  })

  it('leaves out a node that has nothing but its type', () => {
    expect(ldJson({ '@type': 'BreadcrumbList', itemListElement: [] })).toEqual([])
  })
})

describe('opening hours', () => {
  it('reads times as HH:MM', () => {
    expect(clockTime('8:00')).toBe('08:00')
    expect(clockTime(' 17.30 ')).toBe('17:30')
    expect(clockTime('24:00')).toBe('24:00')
    expect(clockTime('24:30')).toBeUndefined()
    expect(clockTime('25:00')).toBeUndefined()
    expect(clockTime('seint')).toBeUndefined()
    expect(clockTime(undefined)).toBeUndefined()
  })

  it('keeps rows with a day and two valid times, days in week order', () => {
    expect(
      openingRows([
        { days: ['fri', 'mon'], opens: '8:00', closes: '17:00' },
        { days: ['sat'], opens: '10:00' },
        { days: [], opens: '10:00', closes: '12:00' },
        { days: ['sun'], opens: 'x', closes: 'y' },
      ]),
    ).toEqual([{ days: ['mon', 'fri'], opens: '08:00', closes: '17:00' }])
  })
})

const business = {
  origin,
  locale: 'is',
  homePath: '/',
  quoteUrl: `${origin}/#tilbod`,
  languages: ['is', 'en'],
}

describe('the business', () => {
  it('has name, contact, area, hours and social pages', () => {
    const [script] = ldJson(
      businessNode({
        ...business,
        name: 'Berghald',
        phone: '555 0100',
        email: 'prufa@example.com',
        area: 'Höfuðborgarsvæðið',
        hours: [{ days: ['mon', 'tue'], opens: '08:00', closes: '16:00' }],
        links: ['https://www.facebook.com/prufa', undefined, 'javascript:alert(1)'],
      }),
    )
    expect(script).toEqual({
      'script:ld+json': {
        '@context': 'https://schema.org',
        '@type': 'HomeAndConstructionBusiness',
        '@id': businessId(origin, '/'),
        name: 'Berghald',
        url: 'https://berghald.is/',
        telephone: '+3545550100',
        email: 'prufa@example.com',
        areaServed: 'Höfuðborgarsvæðið',
        openingHoursSpecification: [
          {
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: ['https://schema.org/Monday', 'https://schema.org/Tuesday'],
            opens: '08:00',
            closes: '16:00',
          },
        ],
        sameAs: ['https://www.facebook.com/prufa'],
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer service',
          telephone: '+3545550100',
          email: 'prufa@example.com',
          url: 'https://berghald.is/#tilbod',
          availableLanguage: ['is', 'en'],
        },
      },
    })
  })

  it('leaves out what is not filled in, and has no contact point without a way to reach them', () => {
    const [script] = ldJson(
      businessNode({ ...business, name: 'Berghald', area: '[Svæði]', hours: [], email: '' }),
    )
    expect(script).toEqual({
      'script:ld+json': {
        '@context': 'https://schema.org',
        '@type': 'HomeAndConstructionBusiness',
        '@id': businessId(origin, '/'),
        name: 'Berghald',
        url: 'https://berghald.is/',
      },
    })
  })
})

describe('services, projects and breadcrumbs', () => {
  it('lists each service at its anchor, with the offered items that are filled in', () => {
    const [script] = ldJson(
      serviceNodes({
        origin,
        path: '/thjonusta',
        homePath: '/',
        providerName: 'Berghald',
        services: [
          { slug: 'hellulogn', name: 'Hellulögn', description: 'Hellur.', items: ['Stéttar', ''] },
          { slug: 'tom', name: '[Heiti þjónustu]' },
        ],
      }),
    )
    const graph = (body(script) as { '@graph': Record<string, unknown>[] })['@graph']
    // A service with no name is left out.
    expect(graph).toHaveLength(1)
    expect(graph[0]).toEqual({
      '@type': 'Service',
      '@id': 'https://berghald.is/thjonusta#hellulogn',
      url: 'https://berghald.is/thjonusta#hellulogn',
      name: 'Hellulögn',
      serviceType: 'Hellulögn',
      description: 'Hellur.',
      provider: { '@type': 'Organization', '@id': businessId(origin, '/'), name: 'Berghald' },
      hasOfferCatalog: {
        '@type': 'OfferCatalog',
        name: 'Hellulögn',
        itemListElement: [
          { '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'Stéttar' } },
        ],
      },
    })
  })

  it('describes a project', () => {
    const [script] = ldJson(
      projectNode({
        origin,
        locale: 'en',
        path: '/en/projects/stett',
        homePath: '/en',
        name: 'A path',
        description: '',
        image: 'https://berghald.is/img/1440/abc',
        year: 2025,
        services: ['Paving', '[x]'],
        providerName: 'Berghald',
      }),
    )
    expect(body(script)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      '@id': 'https://berghald.is/en/projects/stett',
      url: 'https://berghald.is/en/projects/stett',
      name: 'A path',
      image: 'https://berghald.is/img/1440/abc',
      dateCreated: '2025',
      inLanguage: 'en',
      keywords: ['Paving'],
      creator: { '@type': 'Organization', '@id': businessId(origin, '/en'), name: 'Berghald' },
    })
  })

  it('lists projects in order', () => {
    const [script] = ldJson(
      projectListNode({
        origin,
        projects: [
          { path: '/verkefni/a', name: 'A' },
          { path: '/verkefni/x', name: '[Heiti verkefnis]' },
          { path: '/verkefni/b', name: 'B' },
        ],
      }),
    )
    expect(body(script)).toMatchObject({
      '@type': 'ItemList',
      itemListElement: [
        { position: 1, url: 'https://berghald.is/verkefni/a', name: 'A' },
        { position: 2, url: 'https://berghald.is/verkefni/b', name: 'B' },
      ],
    })
  })

  it('numbers the breadcrumb trail and skips a step with no name', () => {
    const [script] = ldJson(
      breadcrumbNode(origin, [
        { name: 'Forsíða', path: '/' },
        { name: '[Heiti]', path: '/x' },
        { name: 'Verkefni', path: '/verkefni' },
      ]),
    )
    expect(body(script)).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { position: 1, name: 'Forsíða', item: 'https://berghald.is/' },
        { position: 2, name: 'Verkefni', item: 'https://berghald.is/verkefni' },
      ],
    })
  })
})
