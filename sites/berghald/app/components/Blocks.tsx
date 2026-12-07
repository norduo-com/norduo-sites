import { type MediaInfo, type PageOf, richTextToHtml, type RichTextValue } from '@norduo/cms'
import { Fragment, type ReactNode } from 'react'

import type cms from '../../cms.config'
import { uniqueAnchors } from '../anchors'
import { CookieTable, type CookieTableBlock } from './blocks/CookieTable'
import { Feature, type FeatureBlock } from './blocks/Feature'
import { Intro, type IntroBlock } from './blocks/Intro'
import { type ProjectCard, RecentProjects, type RecentProjectsBlock } from './blocks/RecentProjects'
import { Reviews, type ReviewsBlock } from './blocks/Reviews'
import {
  type ServiceCard,
  ServicesCarousel,
  type ServicesCarouselBlock,
} from './blocks/ServicesCarousel'
import { Steps, type StepsBlock } from './blocks/Steps'

type StoredBlock = NonNullable<PageOf<typeof cms, 'home'>['blocks']>[number]

/** A page's blocks as they go to the browser: rich text is turned into HTML on the server. */
export type RenderedBlock =
  | { type: 'text'; id?: string; heading?: string; html: string }
  | { type: 'quoteForm'; eyebrow?: string; heading?: string; lead?: string }
  | { type: 'serviceList' }
  | { type: 'projectList' }
  | IntroBlock
  | ServicesCarouselBlock
  | FeatureBlock
  | RecentProjectsBlock
  | StepsBlock
  | ReviewsBlock
  | CookieTableBlock

/** What the blocks that show other content (services, projects, photos) need from the loader. */
export interface RenderContext {
  /** Photos used by blocks, by id (see `blockMediaIds`). */
  media?: ReadonlyMap<string, MediaInfo>
  /** The services on the home page, in season order. */
  services?: readonly ServiceCard[]
  projects?: readonly ProjectCard[]
  /** A link written in Icelandic ("/um-okkur") in the locale being rendered. */
  href?: (link: string) => string
  paths?: { services: string; projects: string }
}

/** Ids of the photos the blocks of a page use, to look up with `mediaByIds`. */
export function blockMediaIds(blocks: readonly StoredBlock[] = []): string[] {
  return blocks.flatMap((b) => (b.type === 'feature' && b.data.image ? [b.data.image.mediaId] : []))
}

/** Rich text as one string, for blocks that style it themselves. */
function plainText(value: RichTextValue = []): string {
  return value
    .map((b) =>
      ('items' in b
        ? b.items.map((i) => i.map((c) => c.text).join(''))
        : [b.children.map((c) => c.text).join('')]
      ).join(' '),
    )
    .join(' ')
}

/**
 * `marks` are the text block's rich text marks, passed in so the config stays out of the
 * client. Block types without a component yet are left out; each comes with its page's ticket.
 */
export function renderBlocks(
  blocks: readonly StoredBlock[] = [],
  marks: Readonly<Record<string, string>> = {},
  ctx: RenderContext = {},
): RenderedBlock[] {
  const anchor = uniqueAnchors()
  const href = ctx.href ?? ((link: string) => link)
  const button = (b: { label?: string; link?: string } | undefined) =>
    b?.label && b.link ? { label: b.label, href: href(b.link) } : undefined
  return blocks.flatMap((block): RenderedBlock[] => {
    switch (block.type) {
      case 'text':
        return [
          {
            type: 'text',
            ...(block.data.heading ? { id: anchor(block.data.heading) } : {}),
            heading: block.data.heading,
            html: richTextToHtml(block.data.body ?? [], marks),
          },
        ]
      case 'quoteForm':
        return [{ type: 'quoteForm', ...block.data }]
      case 'serviceList':
        return [{ type: 'serviceList' }]
      case 'projectList':
        return [{ type: 'projectList' }]
      case 'intro': {
        const text = plainText(block.data.body)
        return text
          ? [
              {
                type: 'intro',
                eyebrow: block.data.eyebrow,
                text,
                button: button(block.data.button),
              },
            ]
          : []
      }
      case 'servicesCarousel':
        return ctx.services?.length && ctx.paths
          ? [
              {
                type: 'servicesCarousel',
                ...block.data,
                href: ctx.paths.services,
                services: [...ctx.services],
              },
            ]
          : []
      case 'feature': {
        const { image, items, buttons, dark, ...text } = block.data
        return [
          {
            type: 'feature',
            ...text,
            items: (items ?? []).map((i) => i.item),
            image: (image && ctx.media?.get(image.mediaId)) ?? null,
            dark: dark === true,
            buttons: (buttons ?? []).flatMap((b) => button(b) ?? []),
          },
        ]
      }
      case 'recentProjects':
        return ctx.projects?.length && ctx.paths
          ? [
              {
                type: 'recentProjects',
                ...block.data,
                href: ctx.paths.projects,
                projects: [...ctx.projects],
              },
            ]
          : []
      case 'steps':
        return block.data.steps?.length
          ? [{ type: 'steps', ...block.data, steps: block.data.steps }]
          : []
      case 'nextSteps':
        // Numbered, for the thank-you hero: no icons or rail.
        return block.data.steps?.length
          ? [{ type: 'steps', inHero: true, ...block.data, steps: block.data.steps }]
          : []
      case 'cookieTable':
        return [
          {
            type: 'cookieTable',
            ...(block.data.heading ? { id: anchor(block.data.heading) } : {}),
            heading: block.data.heading,
          },
        ]
      case 'reviews':
        // Hidden until a review is added.
        return block.data.items?.length
          ? [{ type: 'reviews', ...block.data, items: block.data.items }]
          : []
      default:
        return []
    }
  })
}

/** Whether a page places a block of this type, for pages that fall back to showing it alone. */
export function hasBlock(blocks: readonly RenderedBlock[], type: RenderedBlock['type']): boolean {
  return blocks.some((b) => b.type === type)
}

/**
 * The blocks of a page, in the order editors set in Vefstjórn. A block whose items come from a
 * collection (Þjónustulisti, Verkefnalisti) is drawn by the page that loaded them and passed in
 * as a slot.
 */
export function Blocks({
  blocks,
  slots = {},
  inProse = false,
}: {
  blocks: readonly RenderedBlock[]
  slots?: { serviceList?: ReactNode; projectList?: ReactNode }
  /** Inside a `.prose` column (privacy, cookies), which styles text blocks itself. */
  inProse?: boolean
}) {
  return blocks.map((block, i) => {
    const key = `${block.type}-${String(i)}`
    switch (block.type) {
      case 'intro':
        return <Intro key={key} block={block} />
      case 'servicesCarousel':
        return <ServicesCarousel key={key} block={block} />
      case 'feature':
        return <Feature key={key} block={block} />
      case 'recentProjects':
        return <RecentProjects key={key} block={block} />
      case 'steps':
        return <Steps key={key} block={block} />
      case 'cookieTable':
        return <CookieTable key={key} block={block} />
      case 'reviews':
        return <Reviews key={key} block={block} />
      case 'text':
        return (
          <section
            key={key}
            id={block.id}
            data-block="text"
            className={inProse ? undefined : 'max-w-prose'}
          >
            {block.heading && <h2 className={inProse ? undefined : 'text-3xl'}>{block.heading}</h2>}
            {block.html && (
              <div
                className={`gap-4 flex flex-col ${inProse ? '' : 'mt-4'}`}
                // richTextToHtml escapes every value, so this is never raw editor markup.
                dangerouslySetInnerHTML={{ __html: block.html }}
              />
            )}
          </section>
        )
      case 'serviceList':
        return <Fragment key={key}>{slots.serviceList}</Fragment>
      case 'projectList':
        return <Fragment key={key}>{slots.projectList}</Fragment>
      case 'quoteForm':
        // The form itself comes with the quote form ticket; for now its own text.
        return (
          <section
            key={key}
            id="tilbod"
            data-block="quoteForm"
            className="bg-white scroll-mt-24 rounded-box p-in"
          >
            {block.eyebrow && <p className="text-sm tracking-widest uppercase">{block.eyebrow}</p>}
            {block.heading && <h2 className="mt-4 text-3xl">{block.heading}</h2>}
            {block.lead && <p className="mt-4 max-w-prose">{block.lead}</p>}
          </section>
        )
    }
  })
}
