import type { AttentionItem, Overview as Data } from '@norduo/billing/admin'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { useLoad } from './api'
import { ClientList } from './ClientList'
import { money, number } from './format'
import { attentionText, Failed, Hero, Loading, Tile } from './ui'

/** How much of the yearly limit is worth a warning. */
const NEAR_LIMIT = 0.9

export function Overview() {
  const { t } = useTranslation()
  const { load, retry } = useLoad<Data>('overview')
  useEffect(() => {
    document.title = t('documentTitle', { page: t('overview.title') })
  }, [t])

  return (
    <>
      <Hero title={t('overview.title')} lead={t('overview.lead')} />
      {load.state === 'loading' && <Loading />}
      {load.state === 'error' && <Failed onRetry={retry} />}
      {load.state === 'ok' && <Content data={load.data} />}
    </>
  )
}

function Content({ data }: { data: Data }) {
  const { t } = useTranslation()
  const [showAttention, setShowAttention] = useState(false)
  return (
    <>
      <Figures
        data={data}
        expanded={showAttention}
        onToggle={() => {
          setShowAttention((open) => !open)
        }}
      />
      {showAttention && <Attention items={data.attention} />}
      {data.clients.length ? (
        <ClientList
          clients={data.clients}
          attention={new Set(data.attention.map((a) => a.clientId))}
        />
      ) : (
        <section className="card items-center text-center">
          <h2>{t('clients.title')}</h2>
          <p className="sub">{t('clients.none')}</p>
        </section>
      )}
    </>
  )
}

function Figures({
  data,
  expanded,
  onToggle,
}: {
  data: Data
  expanded: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const { turnoverOre, yearlyLimitOre, year, clients, attention } = data
  const over = turnoverOre > yearlyLimitOre
  const near = !over && turnoverOre >= yearlyLimitOre * NEAR_LIMIT
  return (
    <div className="kpis">
      <div className="card kpi">
        <b className="figure">{money(t, data.mrrOre)}</b>
        <h3>{t('overview.mrr')}</h3>
        <span className="sub">{t('overview.mrrNote')}</span>
      </div>
      <div className="card kpi">
        <b className="figure">
          {data.activeClients}{' '}
          <small className="sub">{t('overview.of', { total: clients.length })}</small>
        </b>
        <h3>{t('overview.active')}</h3>
        {attention.length ? (
          <button
            type="button"
            className="pill r"
            aria-expanded={expanded}
            aria-controls="attention"
            onClick={onToggle}
          >
            {t('overview.attention', { count: attention.length })}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        ) : (
          <span className="sub">
            {t(clients.length ? 'overview.allWell' : 'overview.noClients')}
          </span>
        )}
      </div>
      <div className="card kpi">
        <b className="figure">{money(t, data.subscriptionIncomeOre)}</b>
        <h3>{t('overview.income', { year })}</h3>
        <span className="sub">{t('overview.incomeNote')}</span>
      </div>
      <div className={`card kpi ${over ? 'over' : near ? 'near' : ''}`}>
        <h3>{t('overview.limit', { year })}</h3>
        <b className="figure">
          {number(turnoverOre)}{' '}
          <small className="text-base">
            {t('overview.limitOf', { limit: number(yearlyLimitOre) })}
          </small>
        </b>
        {over ? (
          <b className="text-[15px]">
            {t('overview.limitOver', { amount: money(t, turnoverOre - yearlyLimitOre) })}
          </b>
        ) : near ? (
          <b className="text-[15px]">{t('overview.limitNear')}</b>
        ) : (
          <span className="sub">
            {t('overview.limitShare', {
              percent: Math.round((turnoverOre / yearlyLimitOre) * 100),
            })}
          </span>
        )}
      </div>
    </div>
  )
}

function Attention({ items }: { items: AttentionItem[] }) {
  const { t } = useTranslation()
  return (
    <ul id="attention" aria-label={t('overview.attentionList')} className="flex flex-col gap-grid">
      {items.map((item) => {
        const { tone, title, text } = attentionText(t, item)
        return (
          <li key={`${String(item.clientId)}-${item.kind}`}>
            <Tile
              tone={tone}
              title={t('attention.title', { name: item.name, problem: title })}
              action={
                <Link className="lnk" to={`/vidskiptavinir/${String(item.clientId)}`}>
                  {t('overview.open')}
                  <span className="sr-only"> {item.name}</span>
                </Link>
              }
            >
              {text}
            </Tile>
          </li>
        )
      })}
    </ul>
  )
}
