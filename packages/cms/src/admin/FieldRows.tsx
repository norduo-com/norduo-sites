import { Fragment, type ReactNode } from 'react'

import type { Field } from '../fields'
import { rowsOf } from './rows'

/** A form's fields, side by side where `rowsOf` puts them together and there is room. */
export function FieldRows({
  entries,
  render,
}: {
  entries: [string, Field][]
  /** Returns the field's input, keyed by its name. */
  render: (entry: [string, Field]) => ReactNode
}) {
  return rowsOf(entries).map((row) => {
    const key = row[0]?.[0]
    return row.length > 1 ? (
      <div key={key} className="vs-fieldgrid">
        {row.map(render)}
      </div>
    ) : (
      <Fragment key={key}>{row.map(render)}</Fragment>
    )
  })
}
