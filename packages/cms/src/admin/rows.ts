import type { Field } from '../fields'

type Entry = [string, Field]

/** Kinds whose input is one line, so several can share a row. */
const SHORT = new Set(['text', 'email', 'tel', 'url', 'link', 'date', 'year', 'select'])

function familyOf(field: Field) {
  if (field.kind === 'image') return 'photo'
  if ('multiline' in field && field.multiline) return null
  return SHORT.has(field.kind) ? 'short' : null
}

/**
 * Splits a form's fields into rows, in their own order: neighbouring photos, or neighbouring
 * one-line inputs, make one row; any other field has a row of its own.
 */
export function rowsOf(entries: Entry[]): Entry[][] {
  const rows: Entry[][] = []
  let previous: ReturnType<typeof familyOf> = null
  for (const entry of entries) {
    const family = familyOf(entry[1])
    if (family && family === previous) rows.at(-1)?.push(entry)
    else rows.push([entry])
    previous = family
  }
  return rows
}
