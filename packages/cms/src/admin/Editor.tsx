import { type ReactNode, type SyntheticEvent, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'

import type { ListedDoc } from '../define'
import { type Field, type Fields, schemaOf } from '../fields'
import { deleteConfirmKey, deleteTitleKey } from '../labels'
import { type AdminApi, ApiError, isConflict, type Status } from './api'
import { BirtingCard, EditorColumns } from './BirtingCard'
import { useAdmin } from './context'
import { DeleteDialog } from './DeleteDialog'
import { FieldRows } from './FieldRows'
import { Icon } from './Icon'
import { type FieldErrors, FieldInput } from './inputs'
import { DeleteButton, SaveButton } from './SaveButton'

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
  /** The item's name as the list shows it, for the question before it is deleted. */
  title?: string
  onSaved: (doc: SavedDoc) => void
  onDeleted?: () => void
  /** The screen's own cards, at the foot of the side column. */
  aside?: ReactNode
}

/**
 * How long Eyða shows "Eytt" before the screen moves on: the check takes about 1.2s to draw
 * (`vs-save-draw` in theme.css, which starts at 0.75s and lasts 0.45s).
 */
const DELETED_MS = 1300

type Nested = Field & { fields?: Fields; blocks?: Record<string, { fields: Fields }> }

/** Some field, at any depth (in groups, repeaters and blocks), satisfies `test`. */
function anyField(fields: Fields, test: (field: Field) => boolean): boolean {
  return Object.values(fields).some((field) => {
    if (test(field)) return true
    const nested = field as Nested
    if (nested.fields) return anyField(nested.fields, test)
    if (nested.blocks)
      return Object.values(nested.blocks).some((block) => anyField(block.fields, test))
    return false
  })
}

/** A photo field: a delete leaves its photos in the library. */
const isPhoto = (field: Field) => field.kind === 'image' || field.kind === 'gallery'
/** A text that has a translation, which a delete takes with it. */
const isTranslated = (field: Field) =>
  (field.kind === 'text' || field.kind === 'richText') && field.i18n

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
  title,
  onSaved,
  onDeleted,
  aside,
}: EditorProps) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const { config } = useAdmin()
  const formId = useId()
  const [values, setValues] = useState(doc.data)
  const [status, setStatus] = useState<Status>(doc.status)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  // Edits since the form was opened or last saved.
  const [dirty, setDirty] = useState(false)
  // Eyða: asking first, then `saving` while the server deletes and `saved` once it has.
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState<'idle' | 'saving' | 'saved'>('idle')
  // The move on to the list, while "Eytt" is showing.
  const leaving = useRef<{ timer: ReturnType<typeof setTimeout>; done: () => void } | null>(null)
  // The version this editor last loaded or saved; each save sends it so another tab's save
  // is refused instead of overwritten.
  const version = useRef(doc.updatedAt)
  // Counts changes to the form, so a save can tell whether any came while it ran.
  const edits = useRef(0)

  // Leaving the screen early still tells it the item is gone, so a list doesn't keep it.
  useEffect(
    () => () => {
      if (leaving.current) {
        clearTimeout(leaving.current.timer)
        leaving.current.done()
      }
    },
    [],
  )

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
      // "Vistað" would be wrong with those changes still to save, and they stay unsaved.
      if (edits.current === sentAt) {
        setDirty(false)
        setMessage({ tone: 'ok', text: t('editor.saved') })
      }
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
    setDirty(true)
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

  /** After the question has been answered yes. Eyða runs, and the screen moves on once it is done. */
  async function remove() {
    if (!doc.slug) return
    setConfirmingDelete(false)
    setMessage(null)
    setBusy(true)
    setDeleting('saving')
    try {
      await api.remove(type, doc.slug)
      setDeleting('saved')
      // Without motion there is no check to wait for.
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const done = () => {
        leaving.current = null
        onDeleted?.()
      }
      leaving.current = { timer: setTimeout(done, still ? 0 : DELETED_MS), done }
    } catch (err) {
      setMessage({ tone: 'error', text: failure(err, 'errors.deleteFailed') })
      setDeleting('idle')
      setBusy(false)
    }
  }

  /**
   * The line saying the translations are deleted too. It names the languages when each has a
   * form that fits after "á", and otherwise names none.
   */
  const deleteTranslations = (others: string[]) => {
    const languages = others.map((l) => t(`localesOn.${l}`, { defaultValue: '' }))
    return languages.every(Boolean)
      ? t('editor.deleteTranslations', { languages: languages.join(', ') })
      : t('editor.deleteTranslationsUnnamed')
  }

  /** What else goes with the item, or stays, for the question before it is deleted. */
  const deleteDetails = () => {
    const { defaultLocale, locales } = config.site
    const others = locales.filter((l) => l !== defaultLocale)
    return [
      others.length > 0 && anyField(fields, isTranslated) ? deleteTranslations(others) : null,
      anyField(fields, isPhoto) ? t('editor.deletePhotos') : null,
    ].filter((line) => line !== null)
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
    // Once an item is being deleted the form is inert, so nothing is typed or saved meanwhile.
    <form
      onSubmit={(e) => void save(e)}
      noValidate
      inert={deleting !== 'idle'}
      className="vs-editor"
    >
      <EditorColumns
        main={layout.main.map(({ key, bare, entries }) => (
          <div key={key} className={bare ? 'vs-col' : 'vs-card vs-section'}>
            <FieldRows entries={entries} render={input} />
          </div>
        ))}
        birting={
          <BirtingCard
            dirty={dirty}
            before={
              drafts && (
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
              )
            }
            actions={
              <>
                {preview && drafts && status === 'draft' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openPreview()}
                    className="vs-btn vs-btn-sec vs-btn-lg"
                  >
                    <Icon name="eye" size={18} />
                    {t('actions.preview')}
                  </button>
                )}
                <SaveButton
                  state={saving ? 'saving' : message?.tone === 'ok' ? 'saved' : 'idle'}
                  label={t('actions.save')}
                  disabled={busy}
                  className="vs-btn-lg"
                />
                {doc.slug && onDeleted && (
                  <DeleteButton
                    state={deleting}
                    disabled={busy}
                    onClick={() => {
                      setConfirmingDelete(true)
                    }}
                    className="vs-btn-lg"
                  />
                )}
                {/* "Vistað" shows in the button, so here it is only read out. */}
                <p role="status" className={message?.tone === 'error' ? 'vs-error' : 'sr-only'}>
                  {message?.text}
                </p>
              </>
            }
          />
        }
        side={
          <>
            {layout.publishing.length > 0 && (
              <div className="vs-card">
                <h2>{t('editor.settings')}</h2>
                {layout.publishing.map(input)}
              </div>
            )}
            {layout.side.map((entry) => (
              <div key={entry[0]} className="vs-card vs-section">
                {input(entry)}
              </div>
            ))}
            {aside}
          </>
        }
      />
      {confirmingDelete && (
        <DeleteDialog
          // Each kind of item has its own wording, for the grammar.
          heading={t([`cms:${deleteTitleKey(owner)}`, 'vefstjorn:editor.deleteTitle'])}
          title={title ?? t('list.untitled')}
          details={deleteDetails()}
          confirmLabel={t([`cms:${deleteConfirmKey(owner)}`, 'vefstjorn:editor.deleteConfirm'])}
          onConfirm={() => void remove()}
          onCancel={() => {
            setConfirmingDelete(false)
          }}
        />
      )}
    </form>
  )
}
