import { useTranslation } from 'react-i18next'

export interface ReviewsBlock {
  type: 'reviews'
  eyebrow?: string | undefined
  heading?: string | undefined
  items: { quote: string; name: string; place?: string | undefined }[]
}

/** Customer quotes; the block is left out of the page while it has none (see `renderBlocks`). */
export function Reviews({ block }: { block: ReviewsBlock }) {
  const { t } = useTranslation('site')
  return (
    <section data-block="reviews">
      <div className="sechead">
        <div>
          {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
          <h2 className="h2">{block.heading}</h2>
        </div>
      </div>
      <div className="revs">
        {block.items.map((item, i) => (
          <figure key={i} className="rev" data-reveal="up" data-reveal-delay={(i % 3) * 100}>
            <blockquote>{t('home.quote', { text: item.quote })}</blockquote>
            <figcaption>
              <b className="font-medium">{item.name}</b>
              {item.place && <small className="text-muted text-sm"> · {item.place}</small>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}
