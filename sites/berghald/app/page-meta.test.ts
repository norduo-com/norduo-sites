import { describe, expect, it } from 'vitest'

import { pageMeta, projectMeta, serviceProjectsMeta } from './page-meta'

describe('page titles and descriptions', () => {
  it('gives a page that is not saved yet a title and description of its own', () => {
    expect(pageMeta('services', null, 'is')).toMatchObject({
      title: 'Þjónusta – Berghald',
      description: expect.stringContaining('Þjónusta Berghalds') as unknown,
    })
    expect(pageMeta('about', null, 'en')).toMatchObject({
      title: 'About us – Berghald',
      description: expect.stringContaining('About Berghald') as unknown,
    })
  })

  it('uses what the editor wrote, then the header, before the site texts', () => {
    expect(
      pageMeta('about', { title: 'Um okkur', lead: 'Fjölskyldufyrirtæki.' }, 'is'),
    ).toMatchObject({ title: 'Um okkur – Berghald', description: 'Fjölskyldufyrirtæki.' })
    expect(
      pageMeta(
        'about',
        { title: 'Um okkur', seo: { title: 'Um Berghald', description: 'Okkar saga.' } },
        'is',
      ),
    ).toMatchObject({ title: 'Um Berghald', description: 'Okkar saga.' })
  })

  it('treats a placeholder title or lead as not written', () => {
    expect(pageMeta('about', { title: '[Titill síðu]', lead: '[Inngangur]' }, 'is')).toMatchObject({
      title: 'Um okkur – Berghald',
      description: expect.stringContaining('Um Berghald') as unknown,
    })
  })

  it('titles the home page by what the company does unless the editor set a title', () => {
    expect(pageMeta('home', { title: 'Forsíða' }, 'is').title).toBe(
      'Berghald – garðar, hellulagnir og hleðslur',
    )
    expect(
      pageMeta('home', { title: 'Forsíða', seo: { title: 'Garðar í Reykjavík' } }, 'is').title,
    ).toBe('Garðar í Reykjavík')
  })

  it('gives a project without a summary a description with its title in it', () => {
    const seo = { title: 'Garður – Berghald', description: null, keyword: null, image: null }
    expect(projectMeta(seo, 'Garður', 'is').description).toBe('Verkefni Berghalds: Garður.')
    expect(projectMeta({ ...seo, description: 'Hellulögn.' }, 'Garður', 'is').description).toBe(
      'Hellulögn.',
    )
  })

  it('titles a service filter by the service, apart from the list it filters', () => {
    expect(serviceProjectsMeta('Hellulögn', 'is')).toMatchObject({
      title: 'Hellulögn – verkefni – Berghald',
      description: 'Verkefni Berghalds í flokknum Hellulögn.',
    })
    expect(serviceProjectsMeta('Paving', 'en').title).toBe('Paving projects – Berghald')
  })
})
