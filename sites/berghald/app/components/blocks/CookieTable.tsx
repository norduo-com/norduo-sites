import { useTranslation } from 'react-i18next'

import { COOKIES } from '../../cookies'

export interface CookieTableBlock {
  type: 'cookieTable'
  heading?: string | undefined
}

/** The cookies the site sets: the rows come from the site's code (app/cookies.ts), not Vefstjórn. */
export function CookieTable({ block }: { block: CookieTableBlock }) {
  const { t } = useTranslation('site')
  return (
    <section data-block="cookieTable" className="flex flex-col gap-s2">
      {block.heading && <h2 className="text-3xl">{block.heading}</h2>}
      <div className="bg-white overflow-x-auto rounded-card">
        <table className="w-full text-left">
          <thead>
            <tr>
              {(['name', 'setBy', 'purpose', 'lifetime', 'type'] as const).map((col) => (
                <th key={col} scope="col" className="font-medium p-cp">
                  {t(`cookies.${col}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COOKIES.map((c) => (
              <tr key={c.id} className="border-black/10 border-t">
                <th scope="row" className="font-mono text-sm font-medium p-cp">
                  {c.name}
                </th>
                <td className="p-cp">{t(`cookies.rows.${c.id}.by`)}</td>
                <td className="p-cp">{t(`cookies.rows.${c.id}.purpose`)}</td>
                <td className="p-cp">{t(`cookies.rows.${c.id}.lifetime`)}</td>
                <td className="p-cp">{t(`cookies.rows.${c.id}.type`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
