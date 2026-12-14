import type { BLOCK_ICONS } from '~/content'

import { BlockIcon } from '../BlockIcon'
import { SectionHead } from './SectionHead'

export interface ValuesBlock {
  type: 'values'
  eyebrow?: string | undefined
  heading?: string | undefined
  items: {
    icon?: (typeof BLOCK_ICONS)[number] | undefined
    title: string
    text?: string | undefined
  }[]
}

/** The company's values: an icon, a title and a short text each, in a row of cards. */
export function Values({ block }: { block: ValuesBlock }) {
  return (
    <section data-block="values">
      <SectionHead eyebrow={block.eyebrow} heading={block.heading} />
      <ul className="md:grid-cols-3 grid gap-grid">
        {block.items.map((item, n) => (
          <li
            key={`${item.title}-${String(n)}`}
            className="bg-white gap-3 flex flex-col rounded-card p-tp"
            data-reveal="up"
            data-reveal-delay={Math.min(n, 3) * 100}
          >
            {item.icon && (
              <span className="bg-sage text-green mb-1.5 size-13 flex items-center justify-center rounded-full">
                <BlockIcon name={item.icon} size={24} />
              </span>
            )}
            <h3 className="text-[22px]">{item.title}</h3>
            {item.text && <p className="text-muted text-[15px]">{item.text}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
