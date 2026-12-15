import { useTranslation } from 'react-i18next'

/**
 * How much room a loading state keeps, so the content that replaces it moves little:
 * `card` stands in for a screen's main card, `fill` for a list inside a box that has its own
 * surface, `field` for a single input.
 */
export type LoadingSize = 'card' | 'fill' | 'field'

/**
 * The spinner every screen shows while its data loads, with a label for screen readers. The
 * label also shows beside the spinner when motion is reduced, since a still ring says nothing
 * is happening.
 *
 * A screen's spinner is a status region. A field's sits inside an editor, which already has one
 * (the save result), so it is a progress bar with the same label instead.
 */
export function Loading({ size = 'card' }: { size?: LoadingSize }) {
  const { t } = useTranslation('vefstjorn')
  const label = t('list.loading')
  const spinner = <span aria-hidden="true" className="vs-spinner" />
  return size === 'field' ? (
    <div role="progressbar" aria-label={label} className="vs-loading vs-loading-field">
      {spinner}
      <span aria-hidden="true" className="vs-loading-text">
        {label}
      </span>
    </div>
  ) : (
    <div role="status" className={`vs-loading vs-loading-${size}`}>
      {spinner}
      <span className="vs-loading-text">{label}</span>
    </div>
  )
}
