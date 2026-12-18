import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { type CmsConfig, PAGES_SCREEN } from '../define'
import { VIDEO_TYPE } from '../gallery'
import { collectionLabelKey, pageLabelKey, singletonLabelKey } from '../labels'
import { ALT_MAX, imageUrl, videoUrl } from '../media'
import type { AdminMedia, MediaUseRef, MediaUses } from '../server'
import { type AdminApi, ApiError, isConflict } from './api'
import { Icon } from './Icon'
import { Lightbox, ZoomButton } from './Lightbox'
import { Loading } from './Loading'
import { PageHead } from './PageHead'
import { SaveButton } from './SaveButton'
import { inputClass } from './styles'
import { IMAGE_ACCEPT, UploadError, type UploadErrorCode, uploadImage } from './upload'

const ALL = ''
const UNUSED = ':unused'
const NO_ALT = ':noAlt'

/** Where a document is edited and what owns it, e.g. `collections.equipment`. */
function ownerOf(config: CmsConfig, ref: { type: string; slug: string }) {
  if (ref.type === PAGES_SCREEN && Object.hasOwn(config.pages ?? {}, ref.slug))
    return { key: pageLabelKey(ref.slug), path: `${PAGES_SCREEN}/${ref.slug}` }
  if (Object.hasOwn(config.collections, ref.type)) {
    // A table layout gives each item its own page; a split one opens on the list.
    const table = config.collections[ref.type]?.layout === 'table'
    return {
      key: collectionLabelKey(ref.type),
      path: table ? `${ref.type}/${encodeURIComponent(ref.slug)}` : ref.type,
    }
  }
  const underPages = config.singletons?.[ref.type]?.showUnder === PAGES_SCREEN
  return {
    key: singletonLabelKey(ref.type),
    path: underPages ? `${PAGES_SCREEN}/${ref.type}` : ref.type,
  }
}

/**
 * Myndasafn: every photo, filtered by where it's used (the collections, pages and singletons
 * that use it), Ónotaðar or Án lýsingar. Alt text is edited here, once for every use. A photo
 * used in an `image()` field can't be deleted; one only in galleries is removed from them
 * after a confirmation.
 */
export function MediaScreen({
  api,
  config,
  base,
}: {
  api: AdminApi
  config: CmsConfig
  base: string
}) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const [items, setItems] = useState<AdminMedia[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [filter, setFilter] = useState(ALL)
  const [query, setQuery] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<{ code: UploadErrorCode; detail?: string } | null>(
    null,
  )
  const picker = useRef<HTMLInputElement>(null)
  const filterId = useId()
  const searchId = useId()

  const load = useCallback(() => {
    api.listMedia().then(
      (list) => {
        setItems(list)
        setLoadError(false)
      },
      () => {
        setLoadError(true)
      },
    )
  }, [api])
  useEffect(load, [load])

  const labelOf = (ref: { type: string; slug: string }) =>
    t(ownerOf(config, ref).key, { ns: 'cms' })

  // One filter per owner in use: a collection, a singleton, or a page.
  const owners = [
    ...new Map(
      (items ?? []).flatMap((m) => m.uses).map((u) => [ownerOf(config, u).key, labelOf(u)]),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1], 'is'))

  const needle = query.trim().toLocaleLowerCase('is')
  const shown = (items ?? []).filter((m) => {
    if (filter === UNUSED && m.uses.length > 0) return false
    if (filter === NO_ALT && m.alt) return false
    if (filter !== ALL && !filter.startsWith(':')) {
      if (!m.uses.some((u) => ownerOf(config, u).key === filter)) return false
    }
    if (!needle) return true
    return [m.filename, m.alt ?? ''].some((s) => s.toLocaleLowerCase('is').includes(needle))
  })

  // The lightbox steps through what is on screen, in the order shown; videos have no full-size view.
  const [zoomedId, setZoomedId] = useState<string | null>(null)
  const photos = shown.filter(isPhoto).map((m) => ({ mediaId: m.id, alt: m.alt ?? m.filename }))
  const zoomedAt = photos.findIndex((p) => p.mediaId === zoomedId)

  async function upload(files: File[]) {
    setUploading(true)
    setUploadError(null)
    try {
      for (const file of files) await uploadImage(api, file)
    } catch (err) {
      setUploadError(
        err instanceof UploadError ? { code: err.code, detail: err.detail } : { code: 'failed' },
      )
    } finally {
      setUploading(false)
      load()
    }
  }

  return (
    <section aria-labelledby="media-heading" className="flex flex-col gap-grid">
      <PageHead
        id="media-heading"
        heading={t('nav.media')}
        actions={
          <>
            <input
              ref={picker}
              type="file"
              multiple
              accept={IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label={t('media.upload')}
              disabled={uploading}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                if (files.length) void upload(files)
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => picker.current?.click()}
              className="vs-btn"
            >
              <Icon name="upload" size={18} />
              {uploading ? t('image.uploading') : t('media.upload')}
            </button>
          </>
        }
      />
      {uploadError && (
        <p role="alert" className="vs-error">
          {t(`image.errors.${uploadError.code}`)}
          {uploadError.detail && (
            <span className="vs-help block">
              {t('image.errorDetail', { detail: uploadError.detail })}
            </span>
          )}
        </p>
      )}

      <div className="vs-card">
        <div className="gap-3 flex flex-wrap items-center">
          <div className="vs-search">
            <Icon name="search" size={18} />
            <label htmlFor={searchId} className="sr-only">
              {t('media.search')}
            </label>
            <input
              id={searchId}
              type="search"
              placeholder={t('media.search')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
              }}
              className={inputClass}
            />
          </div>
          <label htmlFor={filterId} className="sr-only">
            {t('media.filter')}
          </label>
          <select
            id={filterId}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
            }}
            className={`${inputClass} sm:w-auto w-full`}
          >
            <option value={ALL}>{t('media.all')}</option>
            {owners.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
            <option value={UNUSED}>{t('media.unused')}</option>
            <option value={NO_ALT}>{t('media.noAlt')}</option>
          </select>
        </div>

        {loadError && <p role="alert">{t('errors.loadFailed')}</p>}
        {!items && !loadError && <Loading size="fill" />}
        {items && shown.length === 0 && <p className="vs-sub">{t('media.empty')}</p>}
        {shown.length > 0 && (
          <ul className="vs-photos">
            {shown.map((m) => (
              <MediaCard
                key={m.id}
                api={api}
                item={m}
                labelOf={labelOf}
                hrefOf={(ref) => `${base}/${ownerOf(config, ref).path}`}
                onOpen={() => {
                  setZoomedId(m.id)
                }}
                onChanged={(alt) => {
                  setItems((list) => list?.map((i) => (i.id === m.id ? { ...i, alt } : i)) ?? null)
                }}
                onDeleted={() => {
                  setItems((list) => list?.filter((i) => i.id !== m.id) ?? null)
                }}
              />
            ))}
          </ul>
        )}
      </div>
      {zoomedAt >= 0 && (
        <Lightbox
          images={photos}
          index={zoomedAt}
          onIndex={(i) => {
            setZoomedId(photos[i]?.mediaId ?? null)
          }}
          onClose={() => {
            setZoomedId(null)
          }}
        />
      )}
    </section>
  )
}

const isPhoto = (m: AdminMedia) => m.mime !== VIDEO_TYPE

interface Asking {
  kind: 'blocked' | 'galleries' | 'plain'
  uses: MediaUses
}

function MediaCard({
  api,
  item,
  labelOf,
  hrefOf,
  onOpen,
  onChanged,
  onDeleted,
}: {
  api: AdminApi
  item: AdminMedia
  labelOf: (ref: { type: string; slug: string }) => string
  hrefOf: (ref: { type: string; slug: string }) => string
  onOpen: () => void
  onChanged: (alt: string | null) => void
  onDeleted: () => void
}) {
  const { t } = useTranslation('vefstjorn')
  const altId = useId()
  const countId = useId()
  const tooLongId = useId()
  const [alt, setAlt] = useState(item.alt ?? '')
  // Only a text saved under an older, longer limit can be over: it is shown whole and can't be
  // saved until it is shortened.
  const tooLong = alt.length > ALT_MAX
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  // Counts changes to the description, so one typed during a save isn't called saved.
  const edits = useRef(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)

  const labelWithTitle = (ref: MediaUseRef) =>
    ref.title ? `${labelOf(ref)}: ${ref.title}` : labelOf(ref)

  async function saveAlt() {
    const editsBefore = edits.current
    setBusy(true)
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      await api.setAlt(item.id, alt)
      onChanged(alt.trim() || null)
      setSaved(edits.current === editsBefore)
    } catch {
      setError(t('errors.saveFailed'))
    } finally {
      setBusy(false)
      setSaving(false)
    }
  }

  async function askDelete() {
    setBusy(true)
    setError(null)
    try {
      const uses = await api.mediaUses(item.id)
      setAsking({
        kind: uses.image.length ? 'blocked' : uses.gallery.length ? 'galleries' : 'plain',
        uses,
      })
    } catch {
      setError(t('errors.loadFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await api.removeMedia(item.id, asking?.kind === 'galleries')
      onDeleted()
    } catch (err) {
      // Someone put it in an image() field meanwhile: show why instead.
      const body = err instanceof ApiError ? (err.body as { uses?: MediaUses } | null) : null
      if (err instanceof ApiError && err.status === 409 && body?.uses) {
        setAsking({ kind: body.uses.image.length ? 'blocked' : 'galleries', uses: body.uses })
      } else setError(t(isConflict(err) ? 'errors.deleteConflict' : 'errors.deleteFailed'))
      setBusy(false)
    }
  }

  const uses = (refs: MediaUseRef[]) => (
    <ul className="pl-5 list-disc">
      {refs.map((r) => (
        <li key={`${r.type}/${r.slug}`}>
          <a href={hrefOf(r)} className="underline">
            {labelWithTitle(r)}
          </a>
        </li>
      ))}
    </ul>
  )

  return (
    <li aria-label={item.filename} className="gap-3 min-w-0 flex flex-col">
      {item.mime === VIDEO_TYPE ? (
        <video
          src={`${videoUrl(item.id)}#t=0.1`}
          preload="metadata"
          muted
          controls
          className="vs-photo"
        />
      ) : (
        <ZoomButton label={t('lightbox.open')} onClick={onOpen}>
          <img
            src={imageUrl(item.id, 480)}
            alt={item.alt ?? ''}
            width={item.width ?? undefined}
            height={item.height ?? undefined}
            loading="lazy"
            style={
              item.lqip ? { backgroundImage: `url(${item.lqip})`, backgroundSize: 'cover' } : {}
            }
            className="vs-photo"
          />
        </ZoomButton>
      )}
      <div>
        <p className="text-sm font-medium truncate" title={item.filename}>
          {item.filename}
        </p>
        <p className="vs-help">
          {item.uses.length
            ? t('media.usedIn', {
                list: [...new Set(item.uses.map(labelOf))].join(', '),
              })
            : t('media.unused')}
        </p>
      </div>

      <form
        className="gap-2 flex flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          void saveAlt()
        }}
      >
        <label htmlFor={altId} className="vs-help">
          {t('media.alt')}
        </label>
        <textarea
          id={altId}
          value={alt}
          rows={2}
          maxLength={ALT_MAX}
          aria-describedby={tooLong ? `${countId} ${tooLongId}` : countId}
          aria-invalid={tooLong || undefined}
          onChange={(e) => {
            // One line of text: pasted line breaks become spaces.
            setAlt(e.target.value.replace(/\s*\n\s*/g, ' '))
            edits.current += 1
            setSaved(false)
          }}
          onKeyDown={(e) => {
            // Enter saves, as it did when this was a single-line field. Not while a save is
            // running or when the key is held down: requestSubmit() skips the disabled button.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (!busy && !e.repeat && !tooLong) e.currentTarget.form?.requestSubmit()
            }
          }}
          className={`${inputClass} vs-input-sm`}
        />
        <p id={countId} className={tooLong ? 'vs-error' : 'vs-help'}>
          <span aria-hidden="true">{`${String(alt.length)}/${String(ALT_MAX)}`}</span>
          <span className="sr-only">{t('media.altCount', { used: alt.length, max: ALT_MAX })}</span>
        </p>
        {tooLong && (
          <p id={tooLongId} className="vs-error">
            {t('media.altTooLong', { max: ALT_MAX })}
          </p>
        )}
        <div className="gap-2 flex flex-wrap items-center">
          <SaveButton
            state={saving ? 'saving' : saved ? 'saved' : 'idle'}
            label={t('media.saveAlt')}
            disabled={busy || tooLong}
            className="vs-btn-sec vs-btn-sm"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void askDelete()}
            className="vs-link vs-link-danger"
          >
            {t('actions.delete')}
          </button>
          <span role="status" className="sr-only">
            {saved ? t('editor.saved') : ''}
          </span>
        </div>
      </form>
      {error && (
        <p role="alert" className="vs-error">
          {error}
        </p>
      )}

      {asking?.kind === 'blocked' && (
        <div role="alert" className="vs-box bg-vs-warn-bg text-sm border-transparent">
          <p>{t('media.blocked')}</p>
          {uses(asking.uses.image)}
          <button
            type="button"
            onClick={() => {
              setAsking(null)
            }}
            className="vs-link self-start"
          >
            {t('actions.close')}
          </button>
        </div>
      )}
      {asking && asking.kind !== 'blocked' && (
        <div role="alert" className="vs-box bg-vs-danger-bg text-sm border-transparent">
          {asking.kind === 'galleries' ? (
            <>
              <p>{t('media.confirmGalleries')}</p>
              {uses(asking.uses.gallery)}
            </>
          ) : (
            <p>{t('media.confirmDelete')}</p>
          )}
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
                setAsking(null)
              }}
              className="vs-link"
            >
              {t('actions.cancel')}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
