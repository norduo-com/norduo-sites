import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { i18n } from '../i18n'
import { CallButton } from './CallButton'

describe('CallButton', () => {
  it('has a call button with the Icelandic country code and a quote link', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <CallButton phone="691 8944" quote="/#tilbod" />
        </MemoryRouter>
      </I18nextProvider>,
    )
    expect(screen.getByRole('link', { name: 'Hringdu í 691 8944' }).getAttribute('href')).toBe(
      'tel:+3546918944',
    )
    expect(screen.getByRole('link', { name: 'Fáðu tilboð' }).getAttribute('href')).toBe('/#tilbod')
  })
})
