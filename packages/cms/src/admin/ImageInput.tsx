import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImageValue } from '../fields'
import { imageUrl } from '../media'
import { useAdmin } from './context'
import { Icon } from './Icon'
import { Lightbox, ZoomButton } from './Lightbox'
import { IMAGE_ACCEPT, UploadError, type UploadErrorCode, uploadImage } from './upload'

/** One photo: pick a file, see it, replace or remove it. The upload starts on pick. */
export function ImageInput({
  id,
  describedBy,
  invalid,
  value,
  onChange,
}: {
  id: string
  describedBy?: string
  invalid: boolean
  value: unknown
  onChange: (value: unknown) => void
}) {
  const { api } = useAdmin()
  const { t } = useTranslation('vefstjorn')
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [error, setError] = useState<{ code: UploadErrorCode; detail?: string } | null>(null)
  const current = value as ImageValue | undefined

  async function pick(file: File) {
    setBusy(true)
    setError(null)
    try {
      const media = await uploadImage(api, file)
      onChange({ ...current, mediaId: media.id })
    } catch (err) {
      setError(
        err instanceof UploadError ? { code: err.code, detail: err.detail } : { code: 'failed' },
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gap-2 flex flex-col items-start">
      {current && (
        <ZoomButton
          label={t('lightbox.open')}
          className="max-w-60"
          onClick={() => {
            setZoomed(true)
          }}
        >
          <img src={imageUrl(current.mediaId, 480)} alt={t('image.preview')} className="vs-photo" />
        </ZoomButton>
      )}
      {current && zoomed && (
        <Lightbox
          images={[{ mediaId: current.mediaId, alt: t('image.preview') }]}
          index={0}
          onIndex={() => undefined}
          onClose={() => {
            setZoomed(false)
          }}
        />
      )}
      <input
        ref={picker}
        id={id}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        disabled={busy}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void pick(file)
        }}
      />
      <div className="gap-2 flex flex-wrap items-center">
        <button
          type="button"
          disabled={busy}
          className="vs-btn vs-btn-sec"
          onClick={() => picker.current?.click()}
        >
          <Icon name="upload" size={18} />
          {current ? t('image.replace') : t('image.choose')}
        </button>
        {current && !busy && (
          <button
            type="button"
            className="vs-link vs-link-danger"
            onClick={() => {
              onChange(undefined)
            }}
          >
            {t('image.remove')}
          </button>
        )}
        <span aria-live="polite" className="vs-help">
          {busy ? t('image.uploading') : ''}
        </span>
      </div>
      {error && (
        <p role="alert" className="vs-error">
          {t(`image.errors.${error.code}`)}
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
