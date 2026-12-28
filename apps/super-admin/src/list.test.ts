import type { ClientRow } from '@norduo/billing/admin'
import { describe, expect, it } from 'vitest'

import { number, oneFullStop } from './format'
import { listClients, pageOf } from './list'

const client = (id: number, name: string, more: Partial<ClientRow> = {}): ClientRow => ({
  id,
  name,
  site: `site-${String(id)}`,
  kennitala: null,
  planMonths: 1,
  perMonthOre: 40_000,
  status: 'active',
  failedTries: 0,
  ...more,
})

const clients = [
  client(1, 'Ösp ehf.', { perMonthOre: null, status: 'noCard' }),
  client(2, 'Ýr slf.', { kennitala: '999999-0002' }),
  client(3, 'Ás ehf.', { planMonths: 12, perMonthOre: 36_000 }),
  client(4, 'Apótek hf.'),
  client(5, 'Þúfa ehf.'),
]

const names = (rows: ClientRow[]) => rows.map((c) => c.name)

const all = {
  query: '',
  status: 'all' as const,
  attention: new Set<number>(),
  sort: { key: 'name' as const, direction: 1 as const },
}

describe('the client list', () => {
  it('sorts names as Icelandic orders them', () => {
    expect(names(listClients(clients, all))).toEqual([
      'Apótek hf.',
      'Ás ehf.',
      'Ýr slf.',
      'Þúfa ehf.',
      'Ösp ehf.',
    ])
  })

  it('sorts a letter the Icelandic alphabet lacks after it', () => {
    const rows = [client(1, 'Øre ApS'), client(2, 'Ösp ehf.'), client(3, 'Ás ehf.')]
    expect(names(listClients(rows, all))).toEqual(['Ás ehf.', 'Ösp ehf.', 'Øre ApS'])
  })

  it('sorts a client with no price first, and the other way round', () => {
    const by = (direction: 1 | -1) =>
      listClients(clients, { ...all, sort: { key: 'perMonthOre', direction } }).map((c) => c.id)
    expect(by(1)[0]).toBe(1)
    expect(by(-1).at(-1)).toBe(1)
  })

  it('searches the name, the site and the kennitala', () => {
    const found = (query: string) => listClients(clients, { ...all, query }).map((c) => c.id)
    expect(found('ÞÚFA')).toEqual([5])
    expect(found('site-4')).toEqual([4])
    expect(found('999999-0002')).toEqual([2])
    expect(found('nothing')).toEqual([])
  })

  it('filters by status, or by what needs attention', () => {
    expect(names(listClients(clients, { ...all, status: 'noCard' }))).toEqual(['Ösp ehf.'])
    const attention = new Set([3, 5])
    expect(listClients(clients, { ...all, status: 'attention', attention })).toHaveLength(2)
  })

  it('cuts pages, and stays within them', () => {
    const rows = Array.from({ length: 26 }, (_, i) => i)
    expect(pageOf(rows, '25', 1)).toMatchObject({ rows: [25], page: 1, pages: 2, from: 26, to: 26 })
    expect(pageOf(rows, '25', 9).page).toBe(1)
    expect(pageOf(rows, 'all', 0).rows).toHaveLength(26)
    expect(pageOf([], 'all', 0)).toMatchObject({ rows: [], pages: 1, from: 0, to: 0 })
  })
})

describe('amounts', () => {
  it('groups thousands with dots, and shows aurar only when there are some', () => {
    expect([0, 40_000, 123_456_700, 7_550, -8_000].map(number)).toEqual([
      '0',
      '400',
      '1.234.567',
      '75,50',
      '−80',
    ])
  })
})

describe('a sentence that ends in a short date or a company name', () => {
  it('keeps one full stop, and leaves an ellipsis alone', () => {
    expect(oneFullStop('Ógreitt síðan 1. des..')).toBe('Ógreitt síðan 1. des.')
    expect(oneFullStop('á Gúrka ehf.. Næsta tilraun 1. des..')).toBe(
      'á Gúrka ehf. Næsta tilraun 1. des.',
    )
    expect(oneFullStop('Hleður...')).toBe('Hleður...')
  })
})
