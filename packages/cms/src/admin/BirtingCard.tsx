import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * The columns of a document's form: the fields, and a side column that starts with Birting.
 * Where Birting sits is up to the stylesheet (see `.vs-editor-side`): at the top of the side
 * column in two columns, above the fields in one. It is rendered once, so its controls and
 * their ids exist once whatever the width.
 */
export function EditorColumns({
  birting,
  main,
  side,
}: {
  birting: ReactNode
  main: ReactNode
  /** The cards under Birting, e.g. search engines. */
  side?: ReactNode
}) {
  return (
    <div className="vs-editor-cols">
      <div className="vs-col">{main}</div>
      <div className="vs-col vs-editor-side">
        {birting}
        {side}
      </div>
    </div>
  )
}

/**
 * Birting: what decides how a document goes out. The status, then Forskoða, Vista and Eyða,
 * in that order. It says when there are edits that aren't saved, in a place that is always
 * reserved, so the first edit moves nothing.
 */
export function BirtingCard({
  dirty,
  before,
  actions,
}: {
  /** The form holds edits that aren't saved. */
  dirty: boolean
  /** Above the buttons: the status, or a help text. */
  before?: ReactNode
  /** The buttons, and the line that reports a save or an error. */
  actions: ReactNode
}) {
  const { t } = useTranslation('vefstjorn')
  // Not a labelled region: its name "Birting" would also answer a label search for "Birt".
  return (
    <div className="vs-card vs-birting">
      <div className="vs-birting-head">
        <h2>{t('editor.publishing')}</h2>
        <span className="vs-dirty" data-dirty={dirty}>
          {t('editor.unsaved')}
        </span>
      </div>
      {before}
      <div className="gap-2 flex flex-col">{actions}</div>
    </div>
  )
}
