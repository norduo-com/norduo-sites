import {
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

import type { Field, Fields } from '../fields'
import { fieldLabelKeys } from '../labels'
import type { AdminDocument } from '../server'
import type { Translations, TranslationState } from '../translate'
import { type AdminApi, ApiError, isConflict } from './api'
import { BirtingCard, EditorColumns } from './BirtingCard'
import { useAdmin } from './context'
import { Editor, type EditorProps, layoutOf } from './Editor'
import { FieldRows } from './FieldRows'
import { FieldInput } from './inputs'
import { Loading } from './Loading'
import { SaveButton } from './SaveButton'

type Nested = Field & { fields?: Fields }

/** Has a translatable text somewhere inside. */
function translatable(field: Field): boolean {
  if (field.kind === 'text' || field.kind === 'richText') return field.i18n
  const nested = field as Nested & { blocks?: Record<string, { fields: Fields }> }
  if (nested.fields) return Object.values(nested.fields).some(translatable)
  if (nested.blocks)
    return Object.values(nested.blocks).some((b) => Object.values(b.fields).some(translatable))
  return false
}

/**
 * The fields a translation shows: translatable ones, groups and repeaters cut down to their
 * translatable parts.
 */
export function translatableFields(fields: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([name, field]) => {
      if (!translatable(field)) return []
      const nested = field as Nested
      if ((field.kind === 'group' || field.kind === 'repeater') && nested.fields)
        return [[name, { ...field, fields: translatableFields(nested.fields) }]]
      return [[name, field]]
    }),
  )
}

/** States of the texts under one top-level field, most urgent first. */
const ORDER: TranslationState[] = ['machine', 'failed', 'pending', 'reviewed']
function stateOf(translations: Translations, name: string) {
  const states = Object.entries(translations)
    .filter(([key]) => key === name || key.startsWith(`${name}.`))
    .map(([, e]) => e.state)
  return ORDER.find((s) => states.includes(s))
}
const machineKeys = (translations: Translations, name: string) =>
  Object.entries(translations)
    .filter(([key, e]) => (key === name || key.startsWith(`${name}.`)) && e.state === 'machine')
    .map(([key]) => key)

/**
 * The document editor with a language switch when the site has more than one locale and the
 * document has translatable fields. The default locale is edited in full; another locale only
 * in its translatable texts, which are machine translated after each save of the default one.
 */
export function LocalizedEditor(props: EditorProps) {
  const { config } = useAdmin()
  const { t } = useTranslation('vefstjorn')
  const { defaultLocale, locales } = config.site
  const others = locales.filter((l) => l !== defaultLocale)
  const shown = translatableFields(props.fields)
  const [locale, setLocale] = useState(defaultLocale)
  // A translation editor is mounted from its first opening and then stays, so edits that
  // aren't saved yet survive a switch to another language. Its number counts the times it was
  // loaded afresh: opening a tab that has no unsaved edits reloads it to show the latest
  // machine draft.
  const [loaded, setLoaded] = useState<Record<string, number>>({})
  const unsaved = useRef(new Set<string>())
  const markUnsaved = useCallback((l: string, dirty: boolean) => {
    if (dirty) unsaved.current.add(l)
    else unsaved.current.delete(l)
  }, [])
  const tabsId = useId()

  if (others.length === 0 || Object.keys(shown).length === 0) return <Editor {...props} />
  const slug = props.doc.slug
  const tab = (l: string) => (
    <button
      key={l}
      type="button"
      role="tab"
      id={`${tabsId}-${l}`}
      aria-selected={locale === l}
      aria-controls={l === defaultLocale || l in loaded ? `${tabsId}-${l}-panel` : undefined}
      disabled={l !== defaultLocale && slug === null}
      onClick={() => {
        setLocale(l)
        // Opening a tab again reloads it, unless it is the open one or holds unsaved edits.
        if (l !== defaultLocale && l !== locale && !unsaved.current.has(l))
          setLoaded((all) => ({ ...all, [l]: (all[l] ?? 0) + 1 }))
      }}
      className="vs-pill"
    >
      {/* Without a name, the code. Not Intl: Chrome has no Icelandic data and answers in English. */}
      {t(`locales.${l}`, { defaultValue: l.toUpperCase() })}
    </button>
  )

  return (
    <div className="gap-4 flex flex-col">
      <div className="gap-3 flex flex-wrap items-center">
        <div role="tablist" aria-label={t('translation.language')} className="gap-2 flex">
          {[defaultLocale, ...others].map(tab)}
        </div>
        {/* About the other languages, so not shown on them; it keeps its room there. */}
        <p className={locale === defaultLocale ? 'vs-help' : 'vs-help invisible'}>
          {t('translation.auto')}
        </p>
      </div>
      {/* The default locale's editor stays mounted, so its unsaved edits survive a switch. */}
      <div
        role="tabpanel"
        id={`${tabsId}-${defaultLocale}-panel`}
        aria-labelledby={`${tabsId}-${defaultLocale}`}
        hidden={locale !== defaultLocale}
      >
        <Editor {...props} />
      </div>
      {slug !== null &&
        others
          .filter((l) => l in loaded)
          .map((l) => (
            <div
              key={l}
              role="tabpanel"
              id={`${tabsId}-${l}-panel`}
              aria-labelledby={`${tabsId}-${l}`}
              hidden={locale !== l}
            >
              <TranslationEditor
                key={loaded[l]}
                api={props.api}
                type={props.type}
                slug={slug}
                locale={l}
                owner={props.owner}
                fields={shown}
                previewPath={props.previewPath}
                aside={props.aside}
                onUnsaved={markUnsaved}
              />
            </div>
          ))}
    </div>
  )
}

/** One locale's translatable texts, each flagged Óyfirfarið until edited or approved. */
function TranslationEditor({
  api,
  type,
  slug,
  locale,
  owner,
  fields,
  previewPath,
  aside,
  onUnsaved,
}: {
  api: AdminApi
  type: string
  slug: string
  locale: string
  owner: string
  fields: Fields
  previewPath?: string
  /** The screen's own cards, at the foot of the side column. */
  aside?: ReactNode
  /** Tells whether the form holds edits that aren't saved. */
  onUnsaved: (locale: string, unsaved: boolean) => void
}) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const formId = useId()
  const [doc, setDoc] = useState<AdminDocument | null>(null)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [touched, setTouched] = useState<string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  // `saved` shows in the save button; an approval's message shows as text under it.
  const [message, setMessage] = useState<{
    tone: 'ok' | 'saved' | 'error'
    text: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  // Fields edited since the last save or approval was sent: newer than what comes back.
  const editedSinceSend = useRef(new Set<string>())

  /** `data` from the server, with the named fields as they are in the form. */
  const keeping =
    (data: Record<string, unknown>, names: string[]) => (form: Record<string, unknown>) => ({
      ...data,
      ...Object.fromEntries(names.map((name) => [name, form[name]])),
    })

  const load = () =>
    api.get(type, slug, locale).then(
      (d) => {
        setDoc(d)
        setValues(d.data)
        setTouched([])
      },
      (err: unknown) => {
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'translation.saveSourceFirst'
            : 'errors.loadFailed',
        )
      },
    )

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once per opening
  }, [])

  const hasEdits = touched.length > 0
  useEffect(() => {
    onUnsaved(locale, hasEdits)
    // A reload drops the edits, so the flag must not outlive the editor.
    return () => {
      onUnsaved(locale, false)
    }
  }, [hasEdits, locale, onUnsaved])

  const failure = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) return t('errors.unauthorized')
    return isConflict(err) ? t('errors.conflict') : t('errors.saveFailed')
  }

  async function send(approve: string[] = []) {
    if (!doc) return
    setMessage(null)
    setBusy(true)
    setSaving(approve.length === 0)
    editedSinceSend.current = new Set()
    try {
      // Approving alone sends the stored texts, so unsaved edits elsewhere aren't saved by it.
      const data = approve.length ? doc.data : values
      await api.update(type, slug, {
        status: doc.status,
        locale,
        data,
        approve,
        updatedAt: doc.updatedAt,
      })
      const fresh = await api.get(type, slug, locale)
      setDoc(fresh)
      if (approve.length) setMessage({ tone: 'ok', text: t('translation.approved') })
      else {
        const newer = [...editedSinceSend.current]
        setValues(keeping(fresh.data, newer))
        setTouched(newer)
        // "Vistað" would be wrong with those edits still to save.
        if (newer.length === 0) setMessage({ tone: 'saved', text: t('editor.saved') })
      }
    } catch (err) {
      if (isConflict(err)) {
        // The row moved on since it was loaded, most often because saving the default locale
        // machine translated it again. Take the stored version as the base and keep what was
        // edited here; saving again then writes only those texts over it.
        try {
          const fresh = await api.get(type, slug, locale)
          setDoc(fresh)
          setValues(keeping(fresh.data, [...touched, ...editedSinceSend.current]))
          setMessage({ tone: 'error', text: t('translation.changedMeanwhile') })
          return
        } catch {
          // Falls through to the plain conflict message.
        }
      }
      setMessage({ tone: 'error', text: failure(err) })
    } finally {
      setBusy(false)
      setSaving(false)
    }
  }

  const translations = doc?.translations ?? {}

  const submit = (e: SyntheticEvent) => {
    e.preventDefault()
    void send()
  }

  const input = ([name, field]: [string, Field]) => {
    const state = touched.includes(name) ? undefined : stateOf(translations, name)
    const machine = machineKeys(translations, name)
    return (
      <div key={name} className="gap-2 flex flex-col">
        {state && state !== 'reviewed' && (
          <div className="gap-2 flex flex-wrap items-center">
            <span className={state === 'machine' ? 'vs-badge vs-badge-warn' : 'vs-badge'}>
              {t(`translation.state.${state}`)}
            </span>
            {state === 'machine' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void send(machine)}
                className="vs-link underline"
                aria-label={t('translation.approveField', {
                  field: t(fieldLabelKeys(owner, name), { ns: 'cms' }),
                })}
              >
                {t('translation.approve')}
              </button>
            )}
          </div>
        )}
        <FieldInput
          owner={owner}
          name={name}
          field={field}
          path={name}
          idPrefix={formId}
          value={values[name]}
          doc={values}
          previewPath={previewPath}
          translating
          errors={{}}
          onChange={(value) => {
            setValues((v) => ({ ...v, [name]: value }))
            editedSinceSend.current.add(name)
            setTouched((list) => (list.includes(name) ? list : [...list, name]))
            // Any change takes "Vistað" (or an approval's message) away. An error stays.
            setMessage((m) => (m?.tone === 'error' ? m : null))
          }}
        />
      </div>
    )
  }

  // The same columns as the default locale's form: the texts in cards, saving beside them.
  // Columns and Birting are there before the texts are, so nothing moves when they arrive.
  const layout = layoutOf(fields)
  return (
    <form onSubmit={submit} noValidate className="vs-editor">
      <EditorColumns
        main={
          loadError ? (
            <p role="alert">{t(loadError)}</p>
          ) : !doc ? (
            <Loading />
          ) : (
            layout.main.map(({ key, bare, entries }) => (
              <div key={key} className={bare ? 'vs-col' : 'vs-card vs-section'}>
                <FieldRows entries={entries} render={input} />
              </div>
            ))
          )
        }
        birting={
          <BirtingCard
            dirty={hasEdits}
            before={<p className="vs-sub">{t('translation.help')}</p>}
            actions={
              <>
                <SaveButton
                  state={saving ? 'saving' : message?.tone === 'saved' ? 'saved' : 'idle'}
                  label={t('actions.save')}
                  disabled={busy || !doc}
                  className="vs-btn-lg"
                />
                {/* Not beside the spinner, which is a status region of its own. */}
                {doc && (
                  <p
                    role="status"
                    className={
                      message?.tone === 'error'
                        ? 'vs-error'
                        : message?.tone === 'ok'
                          ? 'text-sm text-vs-ok'
                          : 'sr-only'
                    }
                  >
                    {message?.text}
                  </p>
                )}
              </>
            }
          />
        }
        // The screen's cards come after the side fields, so they wait too and then stay put.
        side={
          (doc !== null || loadError !== null) && (
            <>
              {doc &&
                layout.side.map((entry) => (
                  <div key={entry[0]} className="vs-card vs-section">
                    {input(entry)}
                  </div>
                ))}
              {aside}
            </>
          )
        }
      />
    </form>
  )
}
