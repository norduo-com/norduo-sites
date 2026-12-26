/* The client list: what it can be searched, filtered and sorted by, and its pages. */
import type { ClientRow, ClientStatus } from '@norduo/billing/admin'

export type StatusFilter = 'all' | 'attention' | ClientStatus
export type SortKey = 'name' | 'planMonths' | 'perMonthOre'
export interface Sort {
  key: SortKey
  direction: 1 | -1
}

export const PAGE_SIZES = ['25', '50', '100', 'all'] as const
export type PageSize = (typeof PAGE_SIZES)[number]
const PAGE_SIZE_KEY = 'norduo.pageSize'

export const isPageSize = (value: unknown): value is PageSize =>
  (PAGE_SIZES as readonly unknown[]).includes(value)

/** The size this browser last chose, or 25. */
export function storedPageSize(): PageSize {
  try {
    const stored = localStorage.getItem(PAGE_SIZE_KEY)
    return isPageSize(stored) ? stored : '25'
  } catch (error) {
    console.warn('pageSize', error instanceof Error ? error.name : 'Error')
    return '25'
  }
}

export function storePageSize(size: PageSize) {
  try {
    localStorage.setItem(PAGE_SIZE_KEY, size)
  } catch (error) {
    console.warn('pageSize', error instanceof Error ? error.name : 'Error')
  }
}

/* Icelandic alphabetical order, spelled out because many browsers lack its collation data. */
const ALPHABET = ' -0123456789_.aábcdðeéfghiíjklmnoópqrstuúvwxyýzþæö'
/** A letter's place; one the alphabet lacks, as a Danish ø, goes after it in code order. */
const rank = (letter: string) => {
  const at = ALPHABET.indexOf(letter)
  return String.fromCharCode(at < 0 ? 0x1000 + letter.charCodeAt(0) : 48 + at)
}
const sortable = (text: string) => Array.from(text.toLowerCase(), rank).join('')

const compare = (a: string | number, b: string | number) => (a > b ? 1 : a < b ? -1 : 0)

export function listClients(
  clients: readonly ClientRow[],
  {
    query,
    status,
    attention,
    sort,
  }: {
    query: string
    status: StatusFilter
    /** Who has something to act on. */
    attention: ReadonlySet<number>
    sort: Sort
  },
): ClientRow[] {
  const wanted = query.trim().toLowerCase()
  const matches = (c: ClientRow) =>
    `${c.name} ${c.site} ${c.kennitala ?? ''}`.toLowerCase().includes(wanted)
  const inStatus = (c: ClientRow) =>
    status === 'all' || (status === 'attention' ? attention.has(c.id) : c.status === status)
  const value = (c: ClientRow) => (sort.key === 'name' ? sortable(c.name) : (c[sort.key] ?? 0))

  return clients
    .filter((c) => matches(c) && inStatus(c))
    .sort((a, b) => compare(value(a), value(b)) * sort.direction)
}

/** The rows of page `page` (from 0), kept within what there is. */
export function pageOf<T>(rows: readonly T[], size: PageSize, page: number) {
  const per = size === 'all' ? Math.max(1, rows.length) : Number(size)
  const pages = Math.max(1, Math.ceil(rows.length / per))
  const at = Math.min(Math.max(0, page), pages - 1)
  return {
    rows: rows.slice(at * per, (at + 1) * per),
    page: at,
    pages,
    from: rows.length ? at * per + 1 : 0,
    to: Math.min(rows.length, (at + 1) * per),
  }
}
