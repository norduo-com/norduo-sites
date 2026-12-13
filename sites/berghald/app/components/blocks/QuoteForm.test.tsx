import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { i18n } from '../../i18n'
import { QuoteForm } from './QuoteForm'

// The layout route's loader data: one site key, so the form renders the Turnstile widget.
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useRouteLoaderData: () => ({ titles: {}, quote: { services: [], siteKey: 'site-key' } }),
  useNavigate: () => vi.fn(),
}))

interface WidgetOptions {
  callback: (token: string) => void
}

describe('QuoteForm and Turnstile', () => {
  let widget: WidgetOptions | undefined

  beforeEach(() => {
    widget = undefined
    window.turnstile = {
      render: (_el, options) => {
        widget = options
        return 'widget'
      },
      reset: vi.fn(),
      remove: vi.fn(),
    }
  })
  afterEach(() => {
    delete window.turnstile
  })

  it('drops the verification error as soon as the token arrives', async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <QuoteForm block={{ type: 'quoteForm' }} />
        </MemoryRouter>
      </I18nextProvider>,
    )
    await waitFor(() => {
      expect(widget).toBeDefined()
    })
    const verifyError = 'Ekki tókst að hlaða staðfestingunni. Endurhladdu síðuna og reyndu aftur.'

    // Sent before Turnstile's callback has fired: there is no token yet.
    fireEvent.click(screen.getByRole('button', { name: 'Senda fyrirspurn' }))
    expect(await screen.findByText(verifyError)).toBeDefined()

    act(() => {
      widget?.callback('a-token')
    })
    await waitFor(() => {
      expect(screen.queryByText(verifyError)).toBeNull()
    })
  })
})
