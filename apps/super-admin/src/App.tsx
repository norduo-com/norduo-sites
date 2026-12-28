import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router'

import { ExpiredContext, useLoad } from './api'
import { ClientPage } from './client/ClientPage'
import { Overview } from './Overview'
import { ExpiredDialog } from './ui'

/** The screens that are still to come show as tabs that lead nowhere yet. */
const LATER_TABS = ['invoices', 'turnover', 'terms', 'system'] as const

function Header() {
  const { t } = useTranslation()
  const { load } = useLoad<{ email: string }>('me')
  const name = load.state === 'ok' ? load.data.email.split('@')[0] : null
  return (
    <header className="top">
      <Link to="/" className="logo">
        <img src="/norduo-logo.svg" alt="Norduo" />
        {t('title')}
      </Link>
      <nav className="tabs" aria-label={t('nav.label')}>
        {/* A client's page belongs to the overview, so it stays the current tab. */}
        <Link to="/" className="cur" aria-current="page">
          {t('nav.overview')}
        </Link>
        {LATER_TABS.map((tab) => (
          <span key={tab} aria-disabled="true">
            {t(`nav.${tab}`)}
          </span>
        ))}
      </nav>
      {name && (
        <div className="who">
          <span className="av" aria-hidden="true">
            {name.slice(0, 1)}
          </span>
          <span className="name">{name}</span>
        </div>
      )}
    </header>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export function App() {
  const [expired, setExpired] = useState(false)
  const expire = useCallback(() => {
    setExpired(true)
  }, [])
  return (
    <ExpiredContext value={expire}>
      <BrowserRouter>
        <ScrollToTop />
        <div className="glow" aria-hidden="true" />
        <Header />
        <main className="page">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/vidskiptavinir/:id/:tab?" element={<ClientPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </BrowserRouter>
      {expired && <ExpiredDialog />}
    </ExpiredContext>
  )
}
