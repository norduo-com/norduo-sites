import { type APIRequestContext, expect, test } from '@playwright/test'

// Plain HTTP requests: nothing here depends on the browser, so one project is enough.
test.beforeEach(({ request: _request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'requests only')
})

const getText = async (request: APIRequestContext, path: string) => {
  const res = await request.get(path)
  expect(res.status(), path).toBe(200)
  return res.text()
}

/** The attributes of every `<tag …>` in the HTML, as the server wrote it. */
function tags(html: string, tag: string) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map(
    (m): Record<string, string | undefined> => {
      const attributes: Record<string, string | undefined> = {}
      for (const a of m[0].matchAll(/([\w:-]+)="([^"]*)"/g)) {
        attributes[(a[1] ?? '').toLowerCase()] = a[2]
      }
      return attributes
    },
  )
}

/** Every JSON-LD script on a page, parsed. */
function jsonLd(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(
    (m) => JSON.parse(m[1] ?? '{}') as Record<string, unknown>,
  )
}

/** Every string anywhere in a value. */
const stringsIn = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(stringsIn)
      : []

const typeOf = (node: Record<string, unknown>) => node['@type']

/** Every address in the sitemap, as a path. */
async function sitemapPaths(request: APIRequestContext) {
  const xml = await getText(request, '/sitemap.xml')
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
    const url = new URL(m[1] ?? '')
    return url.pathname
  })
}

test('every page in the sitemap has its own title, a description, a canonical and alternates', async ({
  request,
}) => {
  const paths = await sitemapPaths(request)
  expect(paths).toContain('/')
  expect(paths).toContain('/en')
  // A filtered project list is a page of its own and is in the sitemap.
  expect(paths.some((p) => /^\/verkefni\/thjonusta\/[a-z0-9-]+$/.test(p))).toBe(true)

  const titles = new Map<string, string>()
  for (const path of paths) {
    const html = await getText(request, path)
    const head = html.slice(0, html.indexOf('</head>'))
    const title = /<title>([^<]+)<\/title>/.exec(head)?.[1]
    expect(title, `${path} title`).toBeTruthy()
    expect(
      tags(head, 'meta').find((m) => m.name === 'description')?.content,
      `${path} description`,
    ).toBeTruthy()
    const links = tags(head, 'link')
    const canonical = links.find((l) => l.rel === 'canonical')?.href
    expect(new URL(canonical ?? 'about:blank').pathname, `${path} canonical`).toBe(path)
    const alternates = links.filter((l) => l.rel === 'alternate' && l.hreflang)
    expect(alternates.map((l) => l.hreflang).sort(), `${path} alternates`).toEqual([
      'en',
      'is',
      'x-default',
    ])

    // Titles are unique among the pages of a language; single projects may share one when an
    // editor names two the same.
    const single = /^\/(verkefni|en\/projects)\/[a-z0-9-]+$/.test(path)
    if (!single) {
      const key = `${path.startsWith('/en') ? 'en' : 'is'}: ${title ?? ''}`
      expect(titles.get(key), `${path} shares its title with ${titles.get(key) ?? ''}`).toBe(
        undefined,
      )
      titles.set(key, path)
    }
  }
})

test('the home page describes the company in JSON-LD, without empty fields', async ({
  request,
}) => {
  const html = await getText(request, '/')
  const business = jsonLd(html).find((n) => typeOf(n) === 'HomeAndConstructionBusiness')
  expect(business).toBeDefined()
  expect(business).toMatchObject({
    name: 'Berghald (prufa)',
    telephone: '+3545550100',
    email: 'prufa@example.com',
    areaServed: 'Prufusvæði',
    openingHoursSpecification: [
      {
        dayOfWeek: expect.arrayContaining(['https://schema.org/Monday']) as unknown,
        opens: '08:00',
        closes: '17:00',
      },
    ],
  })
  // No address, social links or other field the settings leave empty.
  expect(business).not.toHaveProperty('address')
  expect(business).not.toHaveProperty('sameAs')
  expect(stringsIn(jsonLd(html)).filter((s) => /^\[.*\]$/.test(s))).toEqual([])
})

test('services, projects and breadcrumbs are in JSON-LD, and placeholders are not', async ({
  request,
}) => {
  const services = jsonLd(await getText(request, '/thjonusta'))
  const graph = services.find((n) => '@graph' in n)?.['@graph'] as Record<string, unknown>[]
  expect(graph.map((s) => s.name)).toContain('Hellulögn')
  expect(graph[0]).toMatchObject({ '@type': 'Service', provider: { '@id': expect.any(String) } })
  expect(services.some((n) => typeOf(n) === 'BreadcrumbList')).toBe(true)

  const list = jsonLd(await getText(request, '/verkefni'))
  const items = (list.find((n) => typeOf(n) === 'ItemList')?.itemListElement ?? []) as {
    name: string
  }[]
  expect(items.length).toBeGreaterThan(0)
  expect(items.map((i) => i.name)).not.toContain('[Heiti verkefnis]')

  const slug = /\/verkefni\/([a-z0-9-]+)/.exec(await getText(request, '/sitemap.xml'))?.[1]
  const project = jsonLd(await getText(request, `/verkefni/${slug ?? ''}`))
  expect(project.find((n) => typeOf(n) === 'CreativeWork')).toMatchObject({
    name: expect.any(String),
  })
  const trail = project.find((n) => typeOf(n) === 'BreadcrumbList')
  expect(trail?.itemListElement).toHaveLength(3)
})

test('/llms.txt summarises the company, links every public page and says how to get a quote', async ({
  request,
}) => {
  const res = await request.get('/llms.txt')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toContain('text/plain')
  const text = await res.text()
  const origin = new URL(res.url()).origin

  expect(text).toMatch(/^# Berghald/)
  expect(text).toMatch(/^> .+/m)
  // Icelandic first, English second.
  expect(text.indexOf('## Þjónusta')).toBeGreaterThan(-1)
  expect(text.indexOf('## Services')).toBeGreaterThan(text.indexOf('## Þjónusta'))
  expect(text).toMatch(new RegExp(`\\[Hellulögn\\]\\(${origin}/thjonusta#[0-9a-f-]{36}\\)`))
  expect(text).toMatch(new RegExp(`\\(${origin}/en/services#[0-9a-f-]{36}\\)`))
  expect(text).toContain(`(${origin}/um-okkur)`)
  expect(text).toContain(`(${origin}/en/about)`)
  expect(text).toContain(`(${origin}/personuvernd)`)
  // How to get a quote, in both languages.
  expect(text).toContain(`${origin}/#tilbod`)
  expect(text).toContain(`${origin}/en#tilbod`)
  expect(text).toContain('Fáðu tilboð')
  expect(text).toContain('Get a quote')
  expect(text).toContain('Prufusvæði')
  expect(text).toContain('mán, þri, mið, fim, fös: 08:00–17:00')
  // Not the thank-you page, drafts or placeholders.
  expect(text).not.toContain('takk-fyrir')
  expect(text).not.toMatch(/\[Heiti/)

  // Every address in the sitemap but the thank-you page is in the file.
  for (const path of await sitemapPaths(request)) {
    expect(text, path).toContain(`(${origin}${path})`)
  }
})

test('robots.txt welcomes AI crawlers and keeps the admin and the API closed', async ({
  request,
}) => {
  const robots = await getText(request, '/robots.txt')
  expect(robots).toContain('User-agent: GPTBot')
  expect(robots).toContain('Disallow: /vefstjorn')
  expect(robots).toContain('Disallow: /api/')
})

test.describe('the server HTML has the content, with no JavaScript', () => {
  test('home page', async ({ request }) => {
    const html = await getText(request, '/')
    // The hero, with every rotating word, and the intro text, word for word.
    expect(html).toContain('Við mótum lóðina þína')
    expect(html).toContain('hellulagnir, hleðslur, kranavinnu')
    expect(html).toContain('class="bigtext"')
    expect(html).toContain('lýsist')
    // Every word is lit: none is dimmed until the scroll effect starts in the browser.
    expect(html).not.toContain('data-dim')
    // Each carousel card is a link, and the reviews, steps and quote form are all there.
    expect(html).toMatch(/href="\/thjonusta#[0-9a-f-]{36}"/)
    expect(html).toContain('Prufuumsögn um vel unnið verk.')
    expect(html).toContain('Skoðun')
    expect(html).toContain('data-block="quoteForm"')
    expect(html).toContain('Prufugarður í Garðabæ')
  })

  test('services and projects', async ({ request }) => {
    const services = await getText(request, '/thjonusta')
    expect(services).toContain('data-block="serviceList"')
    expect(services).toMatch(/<article[^>]* id="[0-9a-f-]{36}"/)
    const projects = await getText(request, '/verkefni')
    expect(projects).toContain('Prufugarður í Garðabæ')
  })
})
