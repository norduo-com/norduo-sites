import { describe, expect, it } from 'vitest'

import { type LlmsLocale, llmsText } from './llms'

const empty = { services: [], projects: [], pages: [], contact: {} } as const

describe('llms.txt', () => {
  it('has a title, a quoted summary per language and Icelandic before English', () => {
    const text = llmsText({
      name: 'Berghald',
      summaries: ['Íslensk lýsing.', 'English summary.'],
      locales: [
        {
          ...empty,
          locale: 'is',
          services: [{ label: 'Hellulögn', url: 'https://berghald.is/thjonusta#hellulogn' }],
        },
        {
          ...empty,
          locale: 'en',
          services: [{ label: 'Paving', url: 'https://berghald.is/en/services#hellulogn' }],
        },
      ],
    })
    expect(text).toBe(
      [
        '# Berghald',
        '',
        '> Íslensk lýsing.',
        '>',
        '> English summary.',
        '',
        '## Þjónusta',
        '',
        '- [Hellulögn](https://berghald.is/thjonusta#hellulogn)',
        '',
        '## Services',
        '',
        '- [Paving](https://berghald.is/en/services#hellulogn)',
        '',
      ].join('\n'),
    )
  })

  it('puts each link on one line with its note, and leaves out placeholders and unnamed links', () => {
    const is: LlmsLocale = {
      ...empty,
      locale: 'is',
      projects: [
        {
          label: 'Garður [fyrir]\nog stétt',
          url: 'https://berghald.is/verkefni/a',
          note: 'Stutt\nlýsing',
        },
        { label: '[Heiti verkefnis]', url: 'https://berghald.is/verkefni/b' },
        { label: undefined, url: 'https://berghald.is/verkefni/c' },
        { label: 'Hleðsla', url: 'https://berghald.is/verkefni/d', note: '[Lýsing]' },
      ],
    }
    const text = llmsText({ name: 'Berghald', summaries: [], locales: [is] })
    expect(text).toContain(
      '- [Garður \\[fyrir\\] og stétt](https://berghald.is/verkefni/a): Stutt lýsing',
    )
    expect(text).toContain('- [Hleðsla](https://berghald.is/verkefni/d)\n')
    expect(text).not.toContain('Heiti verkefnis')
    expect(text).not.toContain('verkefni/c')
  })

  it('says how to get a quote, with the form when there is one and by contact when not', () => {
    const withForm = llmsText({
      name: 'Berghald',
      summaries: [],
      locales: [
        {
          ...empty,
          locale: 'is',
          contact: {
            phone: '555 0100',
            email: 'prufa@example.com',
            area: 'Prufusvæði',
            quoteUrl: 'https://berghald.is/#tilbod',
            hours: [
              { days: ['mon', 'fri'], opens: '8:00', closes: '17:00' },
              { days: ['sat'], opens: '10:00', closes: 'x' },
            ],
          },
        },
      ],
    })
    expect(withForm).toContain('## Hafa samband')
    expect(withForm).toContain(
      '- Fáðu tilboð: fylltu út tilboðsformið á https://berghald.is/#tilbod.',
    )
    expect(withForm).toContain('- Sími: 555 0100')
    expect(withForm).toContain('- Netfang: prufa@example.com')
    expect(withForm).toContain('- Starfssvæði: Prufusvæði')
    expect(withForm).toContain('- Opnunartími: mán, fös: 08:00–17:00')
    expect(withForm).not.toContain('lau')

    // More than one row: a nested list, so the rows stay apart.
    const twoRows = llmsText({
      name: 'Berghald',
      summaries: [],
      locales: [
        {
          ...empty,
          locale: 'is',
          contact: {
            hours: [
              { days: ['mon', 'tue'], opens: '08:00', closes: '17:00' },
              { days: ['sat'], opens: '10:00', closes: '24:00' },
            ],
          },
        },
      ],
    })
    expect(twoRows).toContain('- Opnunartími:\n  - mán, þri: 08:00–17:00\n  - lau: 10:00–24:00\n')

    const withoutForm = llmsText({
      name: 'Berghald',
      summaries: [],
      locales: [{ ...empty, locale: 'en', contact: { phone: '555 0100' } }],
    })
    expect(withoutForm).toContain('- Get a quote: call or send an email.')
    expect(withoutForm).not.toContain('Email')
  })

  it('leaves out a section with nothing in it', () => {
    const text = llmsText({
      name: 'Berghald',
      summaries: ['[Lýsing]'],
      locales: [{ ...empty, locale: 'is' }],
    })
    expect(text).toBe('# Berghald\n')
  })
})
