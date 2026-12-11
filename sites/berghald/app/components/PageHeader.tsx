import type { ReactNode } from 'react'

import { SiteNav } from './SiteNav'

/**
 * The green box at the top of a page, with the menu in it, then the page's eyebrow,
 * heading and lead from Vefstjórn. A page passes its own content instead as children, and
 * then owns the space under it too; `fill` makes the box as tall as the first screen.
 * Under the menu the content has the same space above and below (`s2`).
 */
export function PageHeader({
  eyebrow,
  heading,
  lead,
  children,
  fill,
}: {
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
  children?: ReactNode
  fill?: boolean | undefined
}) {
  return (
    <header className="wrap pt-g">
      <div
        className={
          fill
            ? 'bg-panel text-white header-fill relative rounded-box'
            : 'bg-panel text-white relative flow-root rounded-box'
        }
      >
        <SiteNav />
        {children ?? (
          <div className="gap-x-12 gap-y-5 flex flex-wrap items-end justify-between px-in py-s2">
            <div className="min-w-0">
              {eyebrow && <p className="eyebrow mb-3.5 text-acc">{eyebrow}</p>}
              <h1 className="max-w-190 text-[clamp(40px,5vw,72px)] leading-[1.05] wrap-anywhere hyphens-auto">
                {heading}
              </h1>
            </div>
            {lead && <p className="lead max-w-md text-white/80">{lead}</p>}
          </div>
        )}
      </div>
    </header>
  )
}
