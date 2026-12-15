import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** Where a site's dev server answers: sites/<name>/scripts/billing-dev.ts. */
const PATH = '/__dev/billing-seed'

interface Info {
  states: string[]
  current: string | null
}

/**
 * Local dev only: a bar to switch the demo data billing shows. The screen renders it behind
 * `import.meta.env.DEV`, so no build contains it, and it shows nothing unless the dev server
 * answers.
 */
export function DevStates({ onSeeded }: { onSeeded: () => void }) {
  const { t } = useTranslation('vefstjorn')
  const id = useId()
  const [info, setInfo] = useState<Info | null>(null)
  // The state being loaded, shown in the dropdown meanwhile so it doesn't snap back.
  const [target, setTarget] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const busy = target !== null

  useEffect(() => {
    let live = true
    fetch(PATH)
      .then(async (res) => (res.ok ? await res.json<Info>() : null))
      .then(
        (data) => {
          if (live) setInfo(data)
        },
        () => undefined,
      )
    return () => {
      live = false
    }
  }, [])

  if (!info) return null

  async function choose(state: string) {
    setTarget(state)
    setFailed(false)
    try {
      const res = await fetch(`${PATH}?state=${encodeURIComponent(state)}`, {
        method: 'POST',
        headers: { 'x-dev-billing': '1' },
      })
      if (!res.ok) throw new Error(String(res.status))
      setInfo({ states: info?.states ?? [], current: state })
      onSeeded()
    } catch {
      setFailed(true)
    } finally {
      setTarget(null)
    }
  }

  return (
    <div className="gap-3 border-amber-500 bg-amber-50 px-4 py-2 text-sm text-amber-900 flex flex-wrap items-center rounded-img border border-dashed">
      <label htmlFor={id} className="font-medium">
        {t('subscription.dev.label')}
      </label>
      <select
        id={id}
        className="vs-input min-h-9"
        value={target ?? info.current ?? ''}
        disabled={busy}
        onChange={(event) => {
          void choose(event.target.value)
        }}
      >
        {info.current === null && (
          <option value="" disabled>
            {t('subscription.dev.choose')}
          </option>
        )}
        {info.states.map((state) => (
          <option key={state} value={state}>
            {state}
          </option>
        ))}
      </select>
      <span role="status">{busy ? t('subscription.dev.busy') : ''}</span>
      {failed && <span role="alert">{t('subscription.dev.failed')}</span>}
      <span>{t('subscription.dev.note')}</span>
    </div>
  )
}
