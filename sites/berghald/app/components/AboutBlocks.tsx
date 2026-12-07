import { type MediaInfo, type PageOf } from '@norduo/cms'
import { listPublished, mediaByIds } from '@norduo/cms/server'

import { BlockIcon } from '~/components/BlockIcon'
import { Blocks, renderBlocks, type RenderedBlock } from '~/components/Blocks'
import { Icon } from '~/components/Icon'
import { Photo } from '~/components/Photo'
import type { BLOCK_ICONS } from '~/content'
import { telHref } from '~/shell'

import cms from '../../cms.config'

type StoredBlock = NonNullable<PageOf<typeof cms, 'about'>['blocks']>[number]
interface Intro {
  eyebrow?: string | undefined
  heading?: string | undefined
}
interface Lead {
  lead?: string | undefined
}

interface Member {
  slug: string
  name: string
  role?: string
  phone?: string
  photo: MediaInfo | null
}
interface Machine {
  slug: string
  name: string
  description?: string
  photo: MediaInfo | null
}

/** The About page's blocks as they go to the browser: photos looked up, collections listed. */
export type AboutBlock =
  | RenderedBlock
  | (Intro &
      Lead & {
        type: 'story'
        text?: string | undefined
        button?: { label: string; href: string } | undefined
        images: MediaInfo[]
      })
  | (Intro & {
      type: 'values'
      items: {
        icon?: (typeof BLOCK_ICONS)[number] | undefined
        title: string
        text?: string | undefined
      }[]
    })
  | (Intro & Lead & { type: 'team'; members: Member[] })
  | (Intro & Lead & { type: 'equipment'; items: Machine[] })

const isType = (type: string) => (b: StoredBlock) => b.type === type

/**
 * Turns the About page's stored blocks into what the page draws. Team and equipment list their
 * published collections; a team member's phone is only included when "Sýna símanúmer á vefnum"
 * is on, so it never reaches the browser otherwise. Other block types go to `renderBlocks`.
 */
export async function loadAboutBlocks(
  db: D1Database,
  blocks: readonly StoredBlock[] = [],
  locale: string,
  marks: Readonly<Record<string, string>>,
  /** Turns a link written in Icelandic ("/verkefni") into the one for the locale being shown. */
  href: (link: string) => string,
): Promise<AboutBlock[]> {
  const [team, equipment] = await Promise.all([
    blocks.some(isType('team'))
      ? listPublished(db, cms, 'team', {
          fields: ['name', 'role', 'phone', 'showPhone', 'photo'],
          locale,
        })
      : [],
    blocks.some(isType('equipment'))
      ? listPublished(db, cms, 'equipment', { fields: ['name', 'description', 'photo'], locale })
      : [],
  ])
  const ids = [
    ...blocks.flatMap((b) =>
      b.type === 'story'
        ? [b.data.image1, b.data.image2, b.data.image3].flatMap((i) => (i ? [i.mediaId] : []))
        : [],
    ),
    ...team.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
    ...equipment.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
  ]
  const media = await mediaByIds(db, ids)
  const photo = (image?: { mediaId: string }) => (image ? (media.get(image.mediaId) ?? null) : null)

  return blocks.flatMap((block): AboutBlock[] => {
    switch (block.type) {
      case 'story': {
        const { image1, image2, image3, button, ...data } = block.data
        const images = [image1, image2, image3].flatMap((i) => photo(i) ?? [])
        // Only a site link or a web, mail or phone address; anything else (`javascript:`) is dropped.
        const link = button?.link
        const safe =
          link !== undefined && (link.startsWith('/') || /^(https?:|mailto:|tel:)/i.test(link))
        return [
          {
            type: 'story',
            ...data,
            button: button?.label && safe ? { label: button.label, href: href(link) } : undefined,
            images,
          },
        ]
      }
      case 'values':
        return [{ type: 'values', ...block.data, items: block.data.items ?? [] }]
      case 'team':
        return [
          {
            type: 'team',
            ...block.data,
            members: team.flatMap(({ slug, data }) =>
              data.name
                ? [
                    {
                      slug,
                      name: data.name,
                      ...(data.role ? { role: data.role } : {}),
                      ...(data.showPhone && data.phone ? { phone: data.phone } : {}),
                      photo: photo(data.photo),
                    },
                  ]
                : [],
            ),
          },
        ]
      case 'equipment':
        return [
          {
            type: 'equipment',
            ...block.data,
            items: equipment.flatMap(({ slug, data }) =>
              data.name
                ? [
                    {
                      slug,
                      name: data.name,
                      ...(data.description ? { description: data.description } : {}),
                      photo: photo(data.photo),
                    },
                  ]
                : [],
            ),
          },
        ]
      default:
        return renderBlocks([block], marks)
    }
  })
}

/** Eyebrow, heading and an optional lead beside it (below it on mobile), as the prototype's section head. */
function SectionHead({
  eyebrow,
  heading,
  lead,
  leadClass = 'max-w-sm',
  dark = false,
}: Intro & Lead & { leadClass?: string; dark?: boolean }) {
  return (
    <div className="sechead" data-reveal="up">
      <div>
        {eyebrow && <p className={`eyebrow ${dark ? 'text-acc' : 'text-green'}`}>{eyebrow}</p>}
        {heading && <h2 className="h2">{heading}</h2>}
      </div>
      {lead && (
        <p className={`lead ${dark ? 'text-white/60' : 'text-muted'} ${leadClass}`}>{lead}</p>
      )}
    </div>
  )
}

/** The About page's blocks, in the order editors set in Vefstjórn. */
export function AboutBlocks({ blocks }: { blocks: readonly AboutBlock[] }) {
  return blocks.map((block, i) => {
    const key = `${block.type}-${String(i)}`
    switch (block.type) {
      case 'story':
        return (
          <section
            key={key}
            data-block="story"
            className={`grid items-center gap-in ${block.images.length > 0 ? 'md:grid-cols-[1.1fr_1fr]' : ''}`}
          >
            {block.images.length > 0 && (
              <div className="collage" data-reveal="up">
                {block.images.map((m) => (
                  <Photo
                    key={m.id}
                    media={m}
                    sizes="(min-width: 768px) 30vw, 50vw"
                    className="h-full w-full"
                  />
                ))}
              </div>
            )}
            <div className="gap-4 flex flex-col" data-reveal="up" data-reveal-delay="100">
              {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
              {block.heading && <h2 className="h2">{block.heading}</h2>}
              {block.lead && <p className="lead text-muted">{block.lead}</p>}
              {block.text && <p className="text-muted whitespace-pre-line">{block.text}</p>}
              {block.button && (
                <div>
                  <a href={block.button.href} className="btn btn-line">
                    {block.button.label}
                    <Icon name="arrow" size={18} />
                  </a>
                </div>
              )}
            </div>
          </section>
        )
      case 'values':
        return (
          <section key={key} data-block="values">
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
      case 'team':
        return (
          <section key={key} data-block="team">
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
      case 'equipment':
        return (
          <section key={key} data-block="equipment" className="bg-ink text-white rounded-box p-in">
            <SectionHead
              eyebrow={block.eyebrow}
              heading={block.heading}
              lead={block.lead}
              leadClass="max-w-md"
              dark
            />
            {block.items.length > 0 && (
              <ul className="tool-grid">
                {block.items.map((m, n) => (
                  <li
                    key={m.slug}
                    className="gap-2 bg-white/6 pb-6 flex flex-col rounded-card p-cp"
                    data-reveal="up"
                    data-reveal-delay={Math.min(n, 3) * 100}
                  >
                    {m.photo && (
                      <Photo
                        media={m.photo}
                        sizes="(min-width: 768px) 25vw, 100vw"
                        className="mb-2 aspect-4/3 w-full rounded-img object-cover"
                      />
                    )}
                    <h3 className="px-1.5 text-xl">{m.name}</h3>
                    {m.description && (
                      <p className="px-1.5 text-white/70 text-[15px]">{m.description}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      default:
        return <Blocks key={key} blocks={[block]} />
    }
  })
}
