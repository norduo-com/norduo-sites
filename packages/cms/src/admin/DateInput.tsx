import { useTranslation } from 'react-i18next'

import { inputClass } from './styles'

const two = (n: number) => String(n).padStart(2, '0')

/**
 * A date() field as day, month and year, so it reads in Icelandic in every browser (a native
 * date input follows the browser's own language). The value is `yyyy-mm-dd`; with a part
 * missing it stays incomplete, which validation flags.
 */
export function DateInput({
  value,
  onChange,
}: {
  value: unknown
  onChange: (value: unknown) => void
}) {
  const { t } = useTranslation('vefstjorn')
  const [year = '', month = '', day = ''] = typeof value === 'string' ? value.split('-') : []
  const set = (y: string, m: string, d: string) => {
    onChange(y || m || d ? `${y}-${m}-${d}` : undefined)
  }
  const options = (length: number, labelOf: (n: number) => string) =>
    Array.from({ length }, (_, i) => (
      <option key={i} value={two(i + 1)}>
        {labelOf(i + 1)}
      </option>
    ))

  return (
    <div className="gap-3 flex flex-wrap items-center">
      <label className="gap-2 flex items-center">
        {t('date.parts.day')}
        <select
          className={inputClass}
          value={day}
          onChange={(e) => {
            set(year, month, e.target.value)
          }}
        >
          <option value="">{t('select.none')}</option>
          {options(31, String)}
        </select>
      </label>
      <label className="gap-2 flex items-center">
        {t('date.parts.month')}
        <select
          className={inputClass}
          value={month}
          onChange={(e) => {
            set(year, e.target.value, day)
          }}
        >
          <option value="">{t('select.none')}</option>
          {options(12, (n) => t(`months.${String(n)}`))}
        </select>
      </label>
      <label className="gap-2 flex items-center">
        {t('date.parts.year')}
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          className={`${inputClass} w-24`}
          value={year}
          onChange={(e) => {
            set(e.target.value.replace(/\D/g, ''), month, day)
          }}
        />
      </label>
    </div>
  )
}
