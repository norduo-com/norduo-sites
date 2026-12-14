import type { MediaInfo } from '@norduo/cms'

import { telHref } from '~/shell'

import { Icon } from '../Icon'
import { Photo } from '../Photo'
import { SectionHead } from './SectionHead'

export interface Member {
  slug: string
  name: string
  role?: string
  phone?: string
  photo: MediaInfo | null
}

export interface TeamBlock {
  type: 'team'
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
  members: Member[]
}

/** The published team members (Teymi); a phone number only shows when "Sýna símanúmer á vefnum" is on. */
export function Team({ block }: { block: TeamBlock }) {
  return (
    <section data-block="team">
      <SectionHead eyebrow={block.eyebrow} heading={block.heading} lead={block.lead} />
      {block.members.length > 0 && (
        <ul className="team-grid">
          {block.members.map((m, n) => (
            <li
              key={m.slug}
              className="bg-white gap-1.5 pb-6 flex flex-col rounded-card p-cp"
              data-reveal="up"
              data-reveal-delay={Math.min(n, 3) * 100}
            >
              {m.photo && (
                <Photo
                  media={m.photo}
                  alt={m.photo.alt ?? m.name}
                  sizes="(min-width: 768px) 25vw, 100vw"
                  className="mb-2.5 aspect-4/5 w-full rounded-img object-cover object-[50%_20%]"
                />
              )}
              <h3 className="px-1.5 text-xl">{m.name}</h3>
              {m.role && <p className="px-1.5 text-muted text-[15px]">{m.role}</p>}
              {m.phone && (
                <a
                  href={telHref(m.phone)}
                  className="mt-1.5 gap-2 px-1.5 text-muted flex items-center text-[15px]"
                >
                  <Icon name="phone" size={15} />
                  {m.phone}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
