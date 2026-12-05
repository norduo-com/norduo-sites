import { useTranslation } from 'react-i18next'

import { COOKIES } from '../../cookies'

export interface CookieTableBlock {
  type: 'cookieTable'
  id?: string
  heading?: string | undefined
}

/** The cookies the site sets: the rows come from the site's code (app/cookies.ts), not Vefstjórn. */
export function CookieTable({ block }: { block: CookieTableBlock }) {
  const { t } = useTranslation('site')
  return (
    <section id={block.id} data-block="cookieTable">
      {block.heading && <h2>{block.heading}</h2>}
      <div className="tablewrap">
        <table className="ctable">
          <thead>
            <tr>
              {(['name', 'setBy', 'purpose', 'lifetime', 'type'] as const).map((col) => (
                <th key={col} scope="col">
                  {t(`cookies.${col}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COOKIES.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>{t(`cookies.rows.${c.id}.by`)}</td>
                <td>{t(`cookies.rows.${c.id}.purpose`)}</td>
                <td>{t(`cookies.rows.${c.id}.lifetime`)}</td>
                <td>{t(`cookies.rows.${c.id}.type`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
