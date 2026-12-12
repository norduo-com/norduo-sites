import type { ReactNode } from 'react'

import { Icon } from './Icon'

/** A screen's title, with the way back above it and its main action beside it. */
export function PageHead({
  heading,
  id,
  back,
  sub,
  actions,
}: {
  heading: string
  /** For a section that is labelled by the title. */
  id?: string
  back?: { href: string; label: string }
  sub?: string
  actions?: ReactNode
}) {
  return (
    <header className="gap-2 flex flex-col">
      {back && (
        <a href={back.href} className="vs-crumb">
          <Icon name="left" size={16} />
          {back.label}
        </a>
      )}
      <div className="vs-head">
        <div className="min-w-0">
          <h1 id={id}>{heading}</h1>
          {sub && <p className="vs-sub">{sub}</p>}
        </div>
        {actions}
      </div>
    </header>
  )
}
