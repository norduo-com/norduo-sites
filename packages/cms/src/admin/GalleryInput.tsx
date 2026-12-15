import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { canBeCover, coverIndex, type GalleryItem, parseVideoLink } from '../gallery'
import { imageUrl, videoUrl } from '../media'
import { useAdmin } from './context'
import { Icon } from './Icon'
import { Lightbox, ZoomButton } from './Lightbox'
import { inputClass } from './styles'
import {
  IMAGE_ACCEPT,
  UploadError,
  type UploadErrorCode,
  uploadImage,
  uploadVideo,
  VIDEO_ACCEPT,
} from './upload'

interface Failure {
  code: UploadErrorCode | 'link'
  detail?: string
}

const failureOf = (err: unknown): Failure =>
  err instanceof UploadError ? { code: err.code, detail: err.detail } : { code: 'failed' }

/**
 * A gallery: photos, MP4 videos and YouTube/Vimeo links in order, one of them the cover.
 * Uploads start on pick; photos go one at a time.
 */
export function GalleryInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: unknown
  onChange: (value: unknown) => void
}) {
  const { api } = useAdmin()
  const { t } = useTranslation('vefstjorn')
  const items = Array.isArray(value) ? (value as GalleryItem[]) : []
  // Uploads finish after renders; each adds to the newest list, not the one it started with.
  const latest = useRef(items)
  useEffect(() => {
    latest.current = Array.isArray(value) ? (value as GalleryItem[]) : []
  }, [value])

  const photos = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLInputElement>(null)
  const poster = useRef<HTMLInputElement>(null)
  const [posterFor, setPosterFor] = useState<number | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<Failure | null>(null)
  const [link, setLink] = useState('')
  const [zoomedAt, setZoomedAt] = useState<number | null>(null)

  const set = (next: GalleryItem[]) => {
    latest.current = next
    onChange(next.length ? next : undefined)
  }
  const update = (index: number, change: (item: GalleryItem) => GalleryItem) => {
    set(latest.current.map((item, i) => (i === index ? change(item) : item)))
  }

  // One upload at a time, even if a file input fires while its button is disabled.
  const running = useRef(false)
  async function run(task: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setError(null)
    try {
      await task()
    } catch (err) {
      setError(failureOf(err))
    } finally {
      running.current = false
      setBusy(null)
    }
  }

  const addPhotos = (files: File[]) =>
    run(async () => {
      let failure: Failure | null = null
      for (const [i, file] of files.entries()) {
        setBusy(t('gallery.uploadingPhotos', { n: i + 1, count: files.length }))
        try {
          const media = await uploadImage(api, file)
          set([...latest.current, { kind: 'image', mediaId: media.id }])
        } catch (err) {
          failure = failureOf(err)
        }
      }
      if (failure) setError(failure)
    })

  const addVideo = (file: File) =>
    run(async () => {
      setBusy(t('gallery.uploadingVideo', { percent: 0 }))
      const { media, frame } = await uploadVideo(api, file, (share) => {
        setBusy(t('gallery.uploadingVideo', { percent: Math.round(share * 100) }))
      })
      // A still from the video becomes its poster; without one, the editor can pick a photo.
      let poster: { mediaId: string } | undefined
      if (frame) {
        setBusy(t('gallery.makingPoster'))
        poster = await uploadImage(api, frame).then(
          (m) => ({ mediaId: m.id }),
          () => undefined,
        )
      }
      set([...latest.current, { kind: 'video', mediaId: media.id, ...(poster && { poster }) }])
    })

  const addPoster = (index: number, file: File) =>
    run(async () => {
      setBusy(t('image.uploading'))
      const media = await uploadImage(api, file)
      update(index, (item) =>
        item.kind === 'video' ? { ...item, poster: { mediaId: media.id } } : item,
      )
    })

  function addLink() {
    if (!parseVideoLink(link)) {
      setError({ code: 'link' })
      return
    }
    setError(null)
    set([...latest.current, { kind: 'embed', url: link.trim() }])
    setLink('')
  }

  const move = (from: number, to: number) => {
    const next = [...latest.current]
    const [item] = next.splice(from, 1)
    if (!item) return
    next.splice(to, 0, item)
    set(next)
  }

  const setCover = (index: number) => {
    set(
      latest.current.map((item, i) => {
        if (item.kind === 'embed') return item
        const { cover: _, ...rest } = item
        return i === index ? { ...rest, cover: true } : rest
      }),
    )
  }

  const cover = coverIndex(items)
  const working = busy !== null

  // What can be opened full size: photos, and a video's poster. `at` is the item's place.
  const viewable = items.flatMap((item, at) => {
    const mediaId =
      item.kind === 'image'
        ? item.mediaId
        : item.kind === 'video' && item.poster
          ? item.poster.mediaId
          : null
    return mediaId ? [{ mediaId, alt: t(`gallery.kind.${item.kind}`, { n: at + 1 }), at }] : []
  })
  const shownAt = viewable.findIndex((v) => v.at === zoomedAt)

  return (
    <div className="gap-3 flex flex-col">
      {zoomedAt !== null && shownAt >= 0 && (
        <Lightbox
          images={viewable}
          index={shownAt}
          onIndex={(i) => {
            setZoomedAt(viewable[i]?.at ?? null)
          }}
          onClose={() => {
            setZoomedAt(null)
          }}
        />
      )}
      {items.length > 0 && (
        <ol className="vs-photos">
          {items.map((item, i) => {
            const n = i + 1
            const key = item.kind === 'embed' ? `${item.url}-${String(i)}` : item.mediaId
            return (
              <li key={key} className="gap-2 min-w-0 flex flex-col">
                {viewable.some((v) => v.at === i) ? (
                  <ZoomButton
                    label={t('lightbox.openItem', { n })}
                    onClick={() => {
                      setZoomedAt(i)
                    }}
                  >
                    <Preview item={item} />
                  </ZoomButton>
                ) : (
                  <Preview item={item} />
                )}
                <div className="gap-1 flex flex-col items-start">
                  <span className="vs-help">{t(`gallery.kind.${item.kind}`, { n })}</span>
                  {item.kind === 'embed' && <span className="text-sm break-all">{item.url}</span>}
                  {item.kind !== 'embed' && (
                    <label className="gap-2 min-h-8 text-sm flex items-center">
                      <input
                        type="radio"
                        className="accent-vs-ink size-4"
                        name={`${id}-cover`}
                        checked={cover === i}
                        disabled={!canBeCover(item) || working}
                        onChange={() => {
                          setCover(i)
                        }}
                      />
                      {t('gallery.cover')}
                      {item.kind === 'video' && !item.poster && (
                        <span className="text-vs-muted">{t('gallery.coverNeedsPoster')}</span>
                      )}
                    </label>
                  )}
                  {item.kind === 'video' && (
                    <div className="gap-1 flex flex-wrap">
                      <button
                        type="button"
                        className="vs-link"
                        disabled={working}
                        onClick={() => {
                          setPosterFor(i)
                          poster.current?.click()
                        }}
                      >
                        {item.poster ? t('gallery.replacePoster') : t('gallery.choosePoster')}
                      </button>
                      {item.poster && (
                        <button
                          type="button"
                          className="vs-link"
                          disabled={working}
                          onClick={() => {
                            update(i, (it) => {
                              if (it.kind !== 'video') return it
                              const { poster: _p, cover: _c, ...rest } = it
                              return rest
                            })
                          }}
                        >
                          {t('gallery.removePoster')}
                        </button>
                      )}
                    </div>
                  )}
                  <div className="gap-1 flex flex-wrap">
                    <button
                      type="button"
                      className="vs-link"
                      disabled={i === 0 || working}
                      aria-label={t('gallery.moveUpItem', { n })}
                      onClick={() => {
                        move(i, i - 1)
                      }}
                    >
                      {t('gallery.moveUp')}
                    </button>
                    <button
                      type="button"
                      className="vs-link"
                      disabled={i === items.length - 1 || working}
                      aria-label={t('gallery.moveDownItem', { n })}
                      onClick={() => {
                        move(i, i + 1)
                      }}
                    >
                      {t('gallery.moveDown')}
                    </button>
                    <button
                      type="button"
                      className="vs-link vs-link-danger"
                      disabled={working}
                      aria-label={t('gallery.removeItem', { n })}
                      onClick={() => {
                        set(latest.current.filter((_, at) => at !== i))
                      }}
                    >
                      {t('gallery.remove')}
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      <input
        ref={photos}
        type="file"
        multiple
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label={t('gallery.addPhotos')}
        disabled={working}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) void addPhotos(files)
        }}
      />
      <input
        ref={video}
        type="file"
        accept={VIDEO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label={t('gallery.addVideo')}
        disabled={working}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void addVideo(file)
        }}
      />
      <input
        ref={poster}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label={t('gallery.choosePoster')}
        disabled={working}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file && posterFor !== null) void addPoster(posterFor, file)
        }}
      />
      <div className="gap-2 flex flex-wrap items-center">
        <button
          type="button"
          className="vs-btn vs-btn-sec"
          disabled={working}
          onClick={() => photos.current?.click()}
        >
          <Icon name="upload" size={18} />
          {t('gallery.addPhotos')}
        </button>
        <button
          type="button"
          className="vs-btn vs-btn-sec"
          disabled={working}
          onClick={() => video.current?.click()}
        >
          <Icon name="upload" size={18} />
          {t('gallery.addVideo')}
        </button>
        <span aria-live="polite" className="vs-help">
          {busy ?? ''}
        </span>
      </div>
      <div className="gap-2 flex flex-wrap items-end">
        <label className="gap-1.5 flex flex-col">
          <span className="vs-label">{t('gallery.link')}</span>
          <input
            type="url"
            inputMode="url"
            autoComplete="off"
            className={`${inputClass} w-80 max-w-full`}
            placeholder="https://www.youtube.com/watch?v=…"
            value={link}
            onChange={(e) => {
              setLink(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addLink()
              }
            }}
          />
        </label>
        <button
          type="button"
          className="vs-btn vs-btn-sec"
          disabled={!link.trim()}
          onClick={addLink}
        >
          {t('gallery.addLink')}
        </button>
      </div>
      <p className="vs-help">{t('gallery.help')}</p>
      {error && (
        <p role="alert" className="vs-error">
          {error.code === 'link' || error.code.startsWith('video')
            ? t(`gallery.errors.${error.code}`)
            : t(`image.errors.${error.code}`)}
          {error.detail && (
            <span className="vs-help block">
              {t('image.errorDetail', { detail: error.detail })}
            </span>
          )}
        </p>
      )}
    </div>
  )
}

function Preview({ item }: { item: GalleryItem }) {
  const { t } = useTranslation('vefstjorn')
  if (item.kind === 'image')
    return <img src={imageUrl(item.mediaId, 480)} alt="" className="vs-photo" />
  if (item.kind === 'video') {
    return item.poster ? (
      <img src={imageUrl(item.poster.mediaId, 480)} alt="" className="vs-photo" />
    ) : (
      <video
        src={`${videoUrl(item.mediaId)}#t=0.1`}
        preload="metadata"
        muted
        className="vs-photo"
      />
    )
  }
  const provider = parseVideoLink(item.url)?.provider
  return (
    <div className="vs-photo text-sm text-vs-muted flex items-center justify-center">
      {provider ? t(`gallery.provider.${provider}`) : t('gallery.kind.embed', { n: '' })}
    </div>
  )
}
