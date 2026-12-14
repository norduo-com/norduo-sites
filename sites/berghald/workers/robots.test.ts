import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { isIndexable, withRobots } from './robots'

const site = 'https://berghald.is'

const robotsTxt = () => readFileSync(resolve(import.meta.dirname, '../public/robots.txt'), 'utf8')

/** The groups of public/robots.txt: the crawlers they name and their rules. */
function groups() {
  const text = robotsTxt()
  const out: { agents: string[]; rules: string[] }[] = []
  let previous = ''
  for (const line of text.split('\n')) {
    const [key, ...rest] = line.split(':')
    const field = key?.trim().toLowerCase() ?? ''
    const value = rest.join(':').trim()
    if (field === 'user-agent') {
      // A user-agent line after a rule starts a new group.
      if (previous !== 'user-agent') out.push({ agents: [], rules: [] })
      out.at(-1)?.agents.push(value.toLowerCase())
    } else if (field === 'allow' || field === 'disallow') {
      out.at(-1)?.rules.push(`${field}: ${value}`)
    }
    if (field) previous = field
  }
  return out
}

describe('noindex by hostname', () => {
  it('lets only the live domain be indexed', () => {
    expect(isIndexable('https://berghald.is/verkefni', site)).toBe(true)
    expect(isIndexable('https://berghald.eythorkonrads.com/', site)).toBe(false)
    expect(isIndexable('https://pr-3-berghald-preview.norduo.workers.dev/', site)).toBe(false)
    expect(isIndexable('http://localhost:5173/en', site)).toBe(false)
  })

  it('sends noindex from the pre-launch host and nothing from the live one', () => {
    const live = withRobots(new Response('ok'), 'https://berghald.is/', site)
    expect(live.headers.get('x-robots-tag')).toBeNull()
    const pre = withRobots(new Response('ok'), 'https://berghald.eythorkonrads.com/en', site)
    expect(pre.headers.get('x-robots-tag')).toBe('noindex')
  })
})

describe('robots.txt', () => {
  it('welcomes AI crawlers and assistants by name', () => {
    const named = groups().flatMap((g) => g.agents)
    for (const bot of ['gptbot', 'chatgpt-user', 'claudebot', 'perplexitybot', 'google-extended']) {
      expect(named).toContain(bot)
    }
  })

  it('keeps the admin and the API closed in every group, so no crawler is let in by its own', () => {
    const all = groups()
    expect(all.length).toBeGreaterThan(0)
    for (const g of all) {
      expect(g.rules).toContain('disallow: /vefstjorn')
      expect(g.rules).toContain('disallow: /api/')
      expect(g.rules).not.toContain('disallow: /')
    }
  })

  it('points to the sitemap', () => {
    expect(robotsTxt()).toContain('Sitemap: https://berghald.is/sitemap.xml')
  })
})
