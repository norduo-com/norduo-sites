import { type ReactNode, type SyntheticEvent, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'

import type { ListedDoc } from '../define'
import { type Field, type Fields, schemaOf } from '../fields'
import { type AdminApi, ApiError, isConflict, type Status } from './api'
import { FieldRows } from './FieldRows'
import { Icon } from './Icon'
import { type FieldErrors, FieldInput } from './inputs'
import { SaveButton } from './SaveButton'

export interface EditorDoc {
  slug: string | null
  status: Status
  data: Record<string, unknown>
  /**
   * When the stored document was last written, or null if it isn't stored yet. Required, so
   * no screen can forget it: the editor sends it back and a null one means "must not exist".
   */
  updatedAt: number | null
}

/** A document the server has stored, as `onSaved` reports it. */
export type SavedDoc = EditorDoc & { slug: string; updatedAt: number }

export interface EditorProps {
  api: AdminApi
  type: string
  /** Label key prefix, e.g. "collections.equipment". */
  owner: string
  fields: Fields
  drafts: boolean
  doc: EditorDoc
  /** The document's path on the site, for the Google preview of a seo() field. */
  previewPath?: string
  /** The collection's `preview`: the item's public path, for the Forskoða button. */
  preview?: (doc: ListedDoc) => string | null
  onSaved: (doc: SavedDoc) => void
  onDeleted?: () => void
  /** The screen's own cards, at the foot of the side column. */
  aside?: ReactNode
}

/** The value at a Zod issue's path, to tell a missing value from a wrong one. */
function valueAt(data: unknown, path: PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (node, key) =>
      typeof node === 'object' && node !== null
        ? (node as Record<PropertyKey, unknown>)[key]
        : undefined,
    data,
  )
}

function errorsFrom(issues: z.core.$ZodIssue[], data: unknown): FieldErrors {
  const out: FieldErrors = {}
  for (const issue of issues) {
    const path = issue.path.map(String).join('.')
    if (path in out) continue
    if (issue.code === 'too_big') out[path] = { key: 'errors.tooLong', max: Number(issue.maximum) }
    else if (issue.code === 'too_small' && issue.origin === 'array' && Number(issue.minimum) > 1)
      out[path] = { key: 'errors.tooFew', min: Number(issue.minimum) }
    else if (
      (issue.code === 'too_small' && issue.origin !== 'number') ||
      (issue.code === 'invalid_type' && valueAt(data, issue.path) === undefined)
    )
      out[path] = { key: 'errors.required' }
    else if (issue.code === 'invalid_format') {
      const format = (issue as { format?: string }).format
      out[path] = {
        key: format === 'email' || format === 'url' ? `errors.${format}` : 'errors.invalid',
      }
    } else if (issue.code === 'custom' && issue.params?.format === 'link')
      out[path] = { key: 'errors.link' }
    else if (issue.code === 'custom' && issue.params?.format === 'range')
      out[path] = { key: 'errors.range' }
    else out[path] = { key: 'errors.invalid' }
  }
  return out
}

type Entry = [string, Field]

/** Kinds with several parts, which get a card of their own. */
const OWN_CARD = new Set(['blocks', 'gallery', 'group', 'repeater'])

/**
 * Where each field goes, by its kind: yes/no fields and addresses with the save button;
 * search engines and relations under it; the rest in the main column, in config order.
 */
export function layoutOf(fields: Fields) {
  const main: { key: string; bare: boolean; entries: Entry[] }[] = []
  const publishing: Entry[] = []
  const side: Entry[] = []
  /** The card that plain fields are being collected in. */
  let card: Entry[] | null = null
  for (const entry of Object.entries(fields)) {
    const [key, { kind }] = entry
    if (kind === 'toggle' || kind === 'slug') publishing.push(entry)
    else if (kind === 'seo' || kind === 'relation') side.push(entry)
    else if (OWN_CARD.has(kind)) {
      // Each block is a card itself, so the list of them has none.
      main.push({ key, bare: kind === 'blocks', entries: [entry] })
      card = null
    } else if (card) card.push(entry)
    else {
      card = [entry]
      main.push({ key, bare: false, entries: card })
    }
  }
  return { main, publishing, side }
}

/**
 * Generic editor for one document, built from its fields (see `inputs.tsx`). Field types
 * without an input yet keep their stored value.
 */
export function Editor({
  api,
  type,
  owner,
  fields,
  drafts,
  doc,
  previewPath,
  preview,
  onSaved,
  onDeleted,
  aside,
}: EditorProps) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const formId = useId()
  const [values, setValues] = useState(doc.data)
  const [status, setStatus] = useState<Status>(doc.status)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  // The version this editor last loaded or saved; each save sends it so another tab's save
  // is refused instead of overwritten.
  const version = useRef(doc.updatedAt)
  // Counts changes to the form, so a save can tell whether any came while it ran.
  const edits = useRef(0)

  const hasServerValues = Object.values(fields).some((f) => f.kind === 'slug')

  const failure = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) return t('errors.unauthorized')
    return isConflict(err) ? t('errors.conflict') : t(fallback)
  }

  /** Validates and saves as `next`; the saved document, or null after showing why it failed. */
  async function persist(next: Status) {
    setMessage(null)
    const parsed = schemaOf(fields).safeParse(values)
    if (!parsed.success) {
      setErrors(errorsFrom(parsed.error.issues, values))
      setMessage({ tone: 'error', text: t('errors.fixFields') })
      return null
    }
    setErrors({})
    setBusy(true)
    setSaving(true)
    const sentAt = edits.current
    try {
      const input = { status: next, data: values } as const
      const stored = doc.slug
        ? {
            slug: doc.slug,
            ...(await api.update(type, doc.slug, { ...input, updatedAt: version.current })),
          }
        : await api.create(type, input)
      version.current = stored.updatedAt
      // The server fills some values itself (slugs), so show what it stored.
      const data = hasServerValues ? (await api.get(type, stored.slug)).data : values
      // A field changed while the save ran is newer than what was stored.
      setValues((now) => ({
        ...data,
        ...Object.fromEntries(Object.entries(now).filter(([name, v]) => v !== values[name])),
      }))
      // "Vistað" would be wrong with those changes still to save.
      if (edits.current === sentAt) setMessage({ tone: 'ok', text: t('editor.saved') })
      const saved = { slug: stored.slug, status: input.status, data, updatedAt: stored.updatedAt }
      onSaved(saved)
      return saved
    } catch (err) {
      setMessage({ tone: 'error', text: failure(err, 'errors.saveFailed') })
      return null
    } finally {
      setBusy(false)
      setSaving(false)
    }
  }

  /** Any change to the form takes "Vistað" off the save button. An error stays. */
  const edited = () => {
    edits.current += 1
    setMessage((m) => (m?.tone === 'ok' ? null : m))
  }

  async function save(e: SyntheticEvent) {
    e.preventDefault()
    await persist(drafts ? status : 'published')
  }

  /**
   * Saves as Drög (never publishes) and opens the public page with a one-hour link in a new
   * tab. The tab is opened first, while the click still counts, so popup blockers allow it.
   * If the save fails no preview opens and the form keeps its values.
   */
  async function openPreview() {
    const tab = window.open('about:blank', '_blank')
    const saved = await persist('draft')
    if (!saved) {
      tab?.close()
      return
    }
    try {
      const path = preview?.(saved)
      if (!path) throw new Error('no preview path')
      const { token } = await api.previewToken(type, saved.slug)
      const url = `${path}?forskodun=${encodeURIComponent(token)}`
      if (tab) tab.location.href = url
      else window.open(url, '_blank')
    } catch {
      tab?.close()
      setMessage({ tone: 'error', text: t('errors.previewFailed') })
    }
  }

  async function remove() {
    if (!doc.slug) return
    setBusy(true)
    try {
      await api.remove(type, doc.slug)
      onDeleted?.()
    } catch (err) {
      setMessage({ tone: 'error', text: failure(err, 'errors.deleteFailed') })
      setBusy(false)
    }
  }

  const layout = layoutOf(fields)
  const input = ([name, field]: Entry) => (
    <FieldInput
      key={name}
      owner={owner}
      name={name}
      field={field}
      path={name}
      idPrefix={formId}
      value={values[name]}
      doc={values}
      previewPath={previewPath}
      errors={errors}
      onChange={(value) => {
        setValues((v) => ({ ...v, [name]: value }))
        edited()
      }}
    />
  )

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="vs-editor">
      <div className="vs-editor-cols">
        <div className="vs-col">
          {layout.main.map(({ key, bare, entries }) => (
            <div key={key} className={bare ? 'vs-col' : 'vs-card vs-section'}>
              <FieldRows entries={entries} render={input} />
            </div>
          ))}
        </div>

        <div className="vs-col">
          <div className="vs-card">
            <h2>{t('editor.publishing')}</h2>
            {drafts && (
              <fieldset>
                <legend className="vs-label mb-1.5">{t('status.label')}</legend>
                <div className="vs-seg">
                  {(['draft', 'published'] as const).map((s) => (
                    <label key={s}>
                      <input
                        type="radio"
                        name={`${formId}-status`}
                        value={s}
                        checked={status === s}
                        onChange={() => {
                          setStatus(s)
                          edited()
                        }}
                      />
                      {t(`status.${s}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {layout.publishing.map(input)}

            <div className="gap-2 flex flex-col">
              <SaveButton
                state={saving ? 'saving' : message?.tone === 'ok' ? 'saved' : 'idle'}
                label={t('actions.save')}
                disabled={busy}
                className="vs-btn-lg"
              />
              {preview && drafts && status === 'draft' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void openPreview()}
                  className="vs-btn vs-btn-sec"
                >
                  <Icon name="eye" size={18} />
                  {t('actions.preview')}
                </button>
              )}
              {/* "Vistað" shows in the button, so here it is only read out. */}
              <p role="status" className={message?.tone === 'error' ? 'vs-error' : 'sr-only'}>
                {message?.text}
              </p>
              {doc.slug && onDeleted && !confirmingDelete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmingDelete(true)
                  }}
                  className="vs-btn vs-btn-danger"
                >
                  {t('actions.delete')}
                </button>
              )}
              {confirmingDelete && (
                <div role="alert" className="vs-box bg-vs-danger-bg text-sm border-transparent">
                  <p>{t('editor.confirmDelete')}</p>
                  <div className="gap-2 flex flex-wrap items-center">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void remove()}
                      className="vs-btn vs-btn-danger-solid vs-btn-sm"
                    >
                      {t('actions.confirmDelete')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingDelete(false)
                      }}
                      className="vs-link"
                    >
                      {t('actions.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {layout.side.map((entry) => (
            <div key={entry[0]} className="vs-card vs-section">
              {input(entry)}
            </div>
          ))}
          {aside}
        </div>
      </div>
    </form>
  )
}
