/* The top of a client's page: the line of facts and the tiles about where it stands. */
import type { ClientPage } from '@norduo/billing/admin'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import { date, dayOf, daysUntil, longDate, money, time } from '../format'
import { attentionText, Tile } from '../ui'

/** What is owed while a payment has failed. */
const owedOre = (data: ClientPage) => (data.failedSince ? (data.payment?.total ?? 0) : 0)

/** "site · kt. · how it pays", or what has happened to the subscription instead. */
export function facts(t: TFunction, data: ClientPage): string {
  const { row, lockedOn, endedOn, pausedOn } = data
  const parts = [row.site]
  if (row.kennitala) parts.push(t('client.kennitala', { kennitala: row.kennitala }))

  // The end comes first: a locked subscription that has ended has no way back.
  if (endedOn) {
    parts.push(t('client.ended', { date: date(t, endedOn) }))
  } else if (row.status === 'locked' && lockedOn) {
    parts.push(
      t(data.lockedByHand ? 'client.lockedByHand' : 'client.lockedOwing', {
        date: dayOf(t, lockedOn),
      }),
    )
    if (data.lockedByHand && owedOre(data)) {
      parts.push(t('client.owed', { amount: money(t, owedOre(data)) }))
    }
  } else if (row.status === 'paused' && pausedOn) {
    parts.push(t('client.paused', { date: dayOf(t, pausedOn) }))
  } else {
    parts.push(
      t(`cycle.${String(row.planMonths)}`).toLowerCase(),
      row.perMonthOre === null
        ? t('client.noPayment')
        : t('client.monthly', { amount: money(t, row.perMonthOre) }),
    )
  }
  return parts.join(' · ')
}

function StateTile({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  const { row, lockedOn, contentKeptUntil, pendingCharge } = data

  if (contentKeptUntil) {
    const days = daysUntil(contentKeptUntil)
    return (
      <Tile tone="g" title={t('tile.ended', { date: longDate(t, contentKeptUntil) })}>
        {days ? t('tile.endedText', { count: days }) : t('tile.endedOverText')}
      </Tile>
    )
  }
  if (row.status === 'locked' && lockedOn) {
    if (!data.lockedByHand) {
      return (
        <Tile tone="r" title={t('tile.lockedOwing')}>
          {t('tile.lockedOwingText')}
        </Tile>
      )
    }
    const owed = owedOre(data)
    const date = dayOf(t, lockedOn)
    return (
      <Tile
        tone="r"
        title={
          owed
            ? t('tile.lockedByHandOwed', { date, amount: money(t, owed) })
            : t('tile.lockedByHand', { date })
        }
      >
        {t(owed ? 'tile.lockedByHandOwedText' : 'tile.lockedByHandText')}
      </Tile>
    )
  }
  if (row.status === 'paused') {
    return (
      <Tile tone="g" title={t('tile.paused')}>
        {t('tile.pausedText')}
      </Tile>
    )
  }
  if (row.status === 'processing' && pendingCharge) {
    return (
      <Tile tone="i" title={t('tile.processing', { amount: money(t, pendingCharge.amountOre) })}>
        {t('tile.processingText', {
          date: dayOf(t, pendingCharge.createdAt),
          time: time(pendingCharge.createdAt),
        })}
      </Tile>
    )
  }
  return null
}

export function Tiles({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  return (
    <>
      <StateTile data={data} />
      {data.attention
        // The lock has its own tile above.
        .filter((item) => item.kind !== 'locked')
        .map((item) => {
          const { tone, title, text } = attentionText(t, item)
          return (
            <Tile key={item.kind} tone={tone} title={title}>
              {text}
            </Tile>
          )
        })}
    </>
  )
}
