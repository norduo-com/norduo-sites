/* eslint-disable -- throwaway prototype */
/*
 * PROTOTYPE (#188), THROWAWAY: not for main. Three ways to show that an English text is
 * approved and to undo it, on the English tab of a page. Switch with ?variant=A|B|C (or ← →).
 * All state is in memory: nothing here talks to the API. Every second text starts out approved
 * so both states are visible. Wording is inline on purpose; it moves to the locale files only
 * for the variant that wins.
 */
import { type ReactNode, useEffect, useState } from 'react'

export type ProtoState = 'machine' | 'reviewed' | 'pending'
export type Variant = 'A' | 'B' | 'C'
const VARIANTS: Variant[] = ['A', 'B', 'C']
const NAMES: Record<Variant, string> = {
  A: 'Merki og afturkalla í línu',
  B: 'Rofi á hverjum texta',
  C: 'Yfirlit í hliðardálki',
}

const EXPLAIN_KEEP =
  'Textinn helst eins og hann er, en er merktur Óyfirfarinn aftur. Hann breytist ekki fyrr en íslenski textinn er vistaður með breytingu. Þá er hann vélþýddur upp á nýtt, eins og alltaf.'
const EXPLAIN_RETRANSLATE =
  'Enski textinn er hreinsaður og vélþýddur upp á nýtt úr íslenska textanum. Það sem þú skrifaðir sjálf/ur hverfur.'

export function readVariant(): Variant | null {
  const v = new URLSearchParams(window.location.search).get('variant')
  return VARIANTS.includes(v as Variant) ? (v as Variant) : null
}

export function useVariant() {
  const [variant, setVariant] = useState<Variant | null>(readVariant)
  const set = (v: Variant) => {
    const url = new URL(window.location.href)
    url.searchParams.set('variant', v)
    window.history.replaceState(null, '', url)
    setVariant(v)
  }
  useEffect(() => {
    if (!variant) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.matches('input, textarea, [contenteditable], [contenteditable] *')) return
      const i = VARIANTS.indexOf(variant)
      if (e.key === 'ArrowLeft')
        set(VARIANTS[(i + VARIANTS.length - 1) % VARIANTS.length] as Variant)
      if (e.key === 'ArrowRight') set(VARIANTS[(i + 1) % VARIANTS.length] as Variant)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  })
  return [variant, set] as const
}

export function ProtoSwitcher({
  variant,
  onChange,
}: {
  variant: Variant
  onChange: (v: Variant) => void
}) {
  const i = VARIANTS.indexOf(variant)
  const go = (d: number) => {
    onChange(VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length] as Variant)
  }
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '8px 14px',
        borderRadius: 999,
        background: '#111',
        color: '#fff',
        fontSize: 14,
        boxShadow: '0 4px 20px rgba(0,0,0,.35)',
      }}
    >
      <button type="button" aria-label="Fyrri" onClick={() => go(-1)}>
        ←
      </button>
      <span>
        PROTOTYPE · {variant} ({NAMES[variant]})
      </span>
      <button type="button" aria-label="Næsta" onClick={() => go(1)}>
        →
      </button>
    </div>
  )
}

/** In-memory approval state; every second text starts approved. */
export function useProtoStates(names: string[], real: (name: string) => ProtoState | undefined) {
  const [states, setStates] = useState<Record<string, ProtoState>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const get = (name: string): ProtoState => {
    const own = states[name]
    if (own) return own
    const i = names.indexOf(name)
    return i % 2 === 1 ? 'reviewed' : real(name) === 'reviewed' ? 'reviewed' : 'machine'
  }
  return {
    get,
    note: (name: string) => notes[name],
    approve: (name: string) => {
      setStates((s) => ({ ...s, [name]: 'reviewed' }))
      setNotes((n) => ({ ...n, [name]: 'Samþykkt.' }))
    },
    undo: (name: string, mode: 'keep' | 'retranslate' = 'keep') => {
      setStates((s) => ({ ...s, [name]: mode === 'keep' ? 'machine' : 'pending' }))
      setNotes((n) => ({
        ...n,
        [name]:
          mode === 'keep'
            ? 'Samþykki afturkallað. Textinn er óbreyttur og merktur Óyfirfarinn.'
            : 'Textinn verður vélþýddur upp á nýtt.',
      }))
    },
    approveAll: () => {
      setStates(Object.fromEntries(names.map((n) => [n, 'reviewed' as const])))
    },
  }
}
export type ProtoApi = ReturnType<typeof useProtoStates>

const Check = () => <span aria-hidden>✓</span>

/** Wraps one text's input in the variant's markings and controls. */
export function ProtoField({
  variant,
  name,
  label,
  api,
  children,
}: {
  variant: Variant
  name: string
  label: string
  api: ProtoApi
  children: ReactNode
}) {
  const state = api.get(name)
  const [asking, setAsking] = useState(false)
  const note = api.note(name)

  if (variant === 'A') {
    return (
      <div className="gap-2 flex flex-col">
        <div className="gap-2 flex flex-wrap items-center">
          {state === 'reviewed' && (
            <>
              <span className="vs-badge vs-badge-ok">
                <Check /> Samþykkt
              </span>
              {!asking && (
                <button type="button" className="vs-link underline" onClick={() => setAsking(true)}>
                  Afturkalla
                </button>
              )}
            </>
          )}
          {state === 'machine' && (
            <>
              <span className="vs-badge vs-badge-warn">Óyfirfarið</span>
              <button type="button" className="vs-link underline" onClick={() => api.approve(name)}>
                Samþykkja
              </button>
            </>
          )}
          {state === 'pending' && <span className="vs-badge">Bíður þýðingar</span>}
        </div>
        {asking && (
          <div className="vs-banner vs-banner-warn">
            <div className="gap-2 flex flex-col">
              <p>Afturkalla samþykki á „{label}“?</p>
              <p className="vs-help">{EXPLAIN_KEEP}</p>
              <div className="gap-2 flex">
                <button
                  type="button"
                  className="vs-btn vs-btn-sm"
                  onClick={() => {
                    api.undo(name)
                    setAsking(false)
                  }}
                >
                  Afturkalla samþykki
                </button>
                <button
                  type="button"
                  className="vs-btn vs-btn-sec vs-btn-sm"
                  onClick={() => setAsking(false)}
                >
                  Hætta við
                </button>
              </div>
            </div>
          </div>
        )}
        {children}
        {note && !asking && <p className="vs-help">{note}</p>}
      </div>
    )
  }

  if (variant === 'B') {
    return (
      <div className="gap-2 flex flex-col">
        <label className="vs-switchrow">
          <span>Yfirfarið og samþykkt</span>
          <input
            type="checkbox"
            className="vs-switch"
            checked={state === 'reviewed'}
            disabled={state === 'pending'}
            onChange={(e) => {
              if (e.target.checked) api.approve(name)
              else api.undo(name)
            }}
          />
        </label>
        {children}
        <p className="vs-help">
          {state === 'reviewed' &&
            'Samþykktur texti. Slökktu á rofanum til að afturkalla; textinn helst en verður merktur Óyfirfarinn.'}
          {state === 'machine' &&
            'Vélþýðing sem enginn hefur farið yfir. Kveiktu á rofanum þegar textinn er réttur.'}
          {state === 'pending' && 'Bíður þýðingar.'}
          {note && state !== 'machine' ? ` ${note}` : ''}
        </p>
      </div>
    )
  }

  // C: a green edge and tick on the text; the controls live in the side column.
  return (
    <div
      className="gap-2 flex flex-col"
      style={
        state === 'reviewed'
          ? { borderLeft: '4px solid var(--color-vs-ok)', paddingLeft: 12 }
          : { borderLeft: '4px solid transparent', paddingLeft: 12 }
      }
    >
      {state === 'reviewed' && (
        <span className="vs-badge vs-badge-ok" style={{ alignSelf: 'flex-start' }}>
          <Check /> Samþykkt
        </span>
      )}
      {state === 'machine' && (
        <span className="vs-badge vs-badge-warn" style={{ alignSelf: 'flex-start' }}>
          Óyfirfarið
        </span>
      )}
      {state === 'pending' && (
        <span className="vs-badge" style={{ alignSelf: 'flex-start' }}>
          Bíður þýðingar
        </span>
      )}
      {children}
    </div>
  )
}

/** Variant C's card: how far the review is, and every text's approval in one place. */
export function ProtoSummary({
  names,
  labelOf,
  api,
}: {
  names: string[]
  labelOf: (name: string) => string
  api: ProtoApi
}) {
  const [asking, setAsking] = useState<string | null>(null)
  const done = names.filter((n) => api.get(n) === 'reviewed').length
  return (
    <div className="vs-card gap-3 flex flex-col">
      <p className="font-medium">Yfirferð ensku textanna</p>
      <p>
        {done} af {names.length} textum samþykktir
      </p>
      <div
        aria-hidden
        style={{
          height: 6,
          borderRadius: 3,
          background: 'var(--color-vs-chip)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${(done / Math.max(names.length, 1)) * 100}%`,
            height: '100%',
            background: 'var(--color-vs-ok)',
          }}
        />
      </div>
      <ul className="gap-2 flex flex-col">
        {names.map((n) => {
          const s = api.get(n)
          return (
            <li key={n} className="gap-1 flex flex-col">
              <div className="gap-2 flex items-center justify-between">
                <span>{labelOf(n)}</span>
                {s === 'reviewed' && (
                  <button
                    type="button"
                    className="vs-link underline"
                    onClick={() => setAsking(asking === n ? null : n)}
                  >
                    Afturkalla
                  </button>
                )}
                {s === 'machine' && (
                  <button
                    type="button"
                    className="vs-link underline"
                    onClick={() => api.approve(n)}
                  >
                    Samþykkja
                  </button>
                )}
                {s === 'pending' && <span className="vs-badge">Bíður þýðingar</span>}
              </div>
              {asking === n && (
                <div className="vs-banner vs-banner-warn">
                  <div className="gap-2 flex flex-col">
                    <p className="vs-help">Hvað á að gera við „{labelOf(n)}“?</p>
                    <button
                      type="button"
                      className="vs-btn vs-btn-sec vs-btn-sm"
                      onClick={() => {
                        api.undo(n, 'keep')
                        setAsking(null)
                      }}
                    >
                      Halda textanum, merkja Óyfirfarinn
                    </button>
                    <p className="vs-help">{EXPLAIN_KEEP}</p>
                    <button
                      type="button"
                      className="vs-btn vs-btn-sec vs-btn-sm"
                      onClick={() => {
                        api.undo(n, 'retranslate')
                        setAsking(null)
                      }}
                    >
                      Þýða aftur úr íslensku
                    </button>
                    <p className="vs-help">{EXPLAIN_RETRANSLATE}</p>
                    <button
                      type="button"
                      className="vs-link underline"
                      onClick={() => setAsking(null)}
                    >
                      Hætta við
                    </button>
                  </div>
                </div>
              )}
              {api.note(n) && asking !== n && <p className="vs-help">{api.note(n)}</p>}
            </li>
          )
        })}
      </ul>
      {done < names.length && (
        <button type="button" className="vs-btn vs-btn-sec" onClick={api.approveAll}>
          Samþykkja alla
        </button>
      )}
    </div>
  )
}
