// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LockedPage } from './LockedPage'

const draw = (props: Partial<Parameters<typeof LockedPage>[0]> = {}) =>
  renderToStaticMarkup(<LockedPage locale="is" company="Prufa ehf." {...props} />)

describe('LockedPage', () => {
  it('says the site is closed, with the ways to reach the company and into Vefstjórn', () => {
    const html = draw({ phone: '555 1234', email: 'prufa@example.com' })
    expect(html).toContain('<html lang="is">')
    expect(html).toContain('<meta name="robots" content="noindex"/>')
    expect(html).toContain('<h1>Vefurinn er tímabundið lokaður.</h1>')
    expect(html).toContain('href="tel:+3545551234"')
    expect(html).toContain('href="mailto:prufa@example.com"')
    expect(html).toContain('href="/vefstjorn"')
    // The page's CSS reaches the browser as written, not HTML-escaped.
    expect(html).toContain("format('woff2')")
    expect(html).not.toContain('<script')
  })

  it('is in English on English paths', () => {
    expect(draw({ locale: 'en' })).toContain('<h1>The website is temporarily closed.</h1>')
  })

  it('leaves out a contact Stillingar does not have, and escapes what it shows', () => {
    const html = draw({ company: '<b>Prufa</b>' })
    expect(html).not.toContain('href="tel:')
    expect(html).not.toContain('href="mailto:')
    expect(html).not.toContain('<b>Prufa</b>')
  })
})
