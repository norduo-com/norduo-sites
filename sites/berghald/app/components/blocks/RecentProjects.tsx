import type { MediaInfo } from '@norduo/cms'
import { useTranslation } from 'react-i18next'

import { Icon } from '../Icon'
import { Photo } from '../Photo'

export interface ProjectCard {
  slug: string
  title: string
  summary?: string | undefined
  image: MediaInfo | null
  alt?: string | undefined
  /** Names of the services the project belongs to. */
  services: string[]
  /** Photos and videos in its gallery. */
  items: number
  href: string
}

export interface RecentProjectsBlock {
  type: 'recentProjects'
  eyebrow?: string | undefined
  heading?: string | undefined
  buttonText?: string | undefined
  /** Where "Sjá öll verkefni" goes. */
  href: string
  projects: ProjectCard[]
}

/** The published projects marked "Sýna á forsíðu", up to four, in the order set in Vefstjórn. */
export function RecentProjects({ block }: { block: RecentProjectsBlock }) {
  const { t } = useTranslation('site')
  return (
    <section data-block="recentProjects" aria-labelledby="projects-heading">
      <div className="sechead">
        <div>
          {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
          <h2 id="projects-heading" className="h2">
            {block.heading}
          </h2>
        </div>
        <a href={block.href} className="btn btn-line">
          {block.buttonText ?? t('home.allProjects')} <Icon name="arrow" />
        </a>
      </div>
      <div className="pgrid">
        {block.projects.map((project, i) => (
          <a
            key={project.slug}
            href={project.href}
            className="pc"
            data-reveal="up"
            data-reveal-delay={(i % 3) * 100}
          >
            <div className="im">
              {project.image && (
                <Photo
                  media={project.image}
                  alt={project.alt ?? project.image.alt ?? ''}
                  sizes="(min-width: 1100px) 33vw, (min-width: 768px) 50vw, 100vw"
                />
              )}
              {project.items > 0 && (
                <span className="cnt gap-1.5 flex items-center">
                  <Icon name="photo" size={14} />
                  {t('home.photos', { count: project.items })}
                </span>
              )}
            </div>
            {project.services.length > 0 && (
              <span className="cat">{project.services.join(' · ')}</span>
            )}
            <h3>{project.title}</h3>
            {project.summary && <p>{project.summary}</p>}
            <span className="link">
              {t('home.viewProject')} <Icon name="arrow" size={16} />
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}
