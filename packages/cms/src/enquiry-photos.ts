import {
  ENQUIRY_API,
  MAX_ORIGINAL_BYTES,
  MAX_RAW_PHOTO_BYTES,
  PHOTO_EDGE,
  THUMB_EDGE,
} from './enquiry'
import { stripMetadata } from './metadata'

/*
 * Quote-form photos, in the visitor's browser (issue #45): each photo is shrunk to ≤ 2048 px
 * as a JPEG with its EXIF and GPS removed, plus a ≤ 400 px thumbnail. A HEIC the browser can't
 * decode goes up as it is (≤ 8 MB). Nothing here reads the photo's metadata: the canvas drops
 * it, and `stripMetadata` removes the small EXIF block Safari writes into canvas JPEGs.
 */

export type PhotoErrorCode = 'tooBig' | 'rawTooBig' | 'unsupported' | 'failed'

export class PhotoError extends Error {
  constructor(readonly code: PhotoErrorCode) {
    super(code)
  }
}

/** What the file picker offers. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

export interface PreparedPhoto {
  name: string
  type: string
  full: Blob
  /** Missing for a HEIC the browser can't decode. */
  thumb: Blob | null
}

const isHeic = (file: File) => /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(file.name)

/** The size that fits `width` × `height` inside `edge`, never larger than the original. */
export function fitWithin(width: number, height: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

async function jpegOf(bitmap: ImageBitmap, edge: number, quality: number): Promise<Blob> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, edge)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PhotoError('failed')
  ctx.imageSmoothingQuality = 'high'
  // JPEG has no transparency: white behind a PNG instead of black.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', quality)
  })
  if (blob?.type !== 'image/jpeg') throw new PhotoError('failed')
  const clean = stripMetadata(new Uint8Array(await blob.arrayBuffer()))
  return new Blob([clean], { type: 'image/jpeg' })
}

/** Makes the full photo and its thumbnail. Throws `PhotoError` for a photo that can't be sent. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (file.size > MAX_ORIGINAL_BYTES) throw new PhotoError('tooBig')
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (bitmap) {
    try {
      return {
        name: file.name,
        type: 'image/jpeg',
        full: await jpegOf(bitmap, PHOTO_EDGE, 0.85),
        thumb: await jpegOf(bitmap, THUMB_EDGE, 0.75),
      }
    } finally {
      bitmap.close()
    }
  }
  if (!isHeic(file)) throw new PhotoError('unsupported')
  if (file.size > MAX_RAW_PHOTO_BYTES) throw new PhotoError('rawTooBig')
  const type = /heif$/i.test(file.type) || /\.heif$/i.test(file.name) ? 'image/heif' : 'image/heic'
  return { name: file.name, type, full: file.slice(0, file.size, type), thumb: null }
}

/** What `POST /enquiries` returns when photos follow. */
export interface PhotoReceipt {
  id: string
  uploads: string[]
  finish?: string | undefined
}

async function request(url: string, init: RequestInit): Promise<boolean> {
  // One more try: a phone on a weak connection drops a request now and then.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, init)
      if (res.ok) return true
      if (res.status < 500) return false
    } catch {
      // Try again.
    }
  }
  return false
}

/**
 * Sends the photos one at a time (full, then thumbnail), then the finish call that makes the
 * Worker send the email. A photo that fails is skipped, and finish is always sent: the
 * enquiry is saved and the visitor has done what they could.
 */
export async function sendPhotos(
  receipt: PhotoReceipt,
  photos: readonly PreparedPhoto[],
  onProgress?: (done: number) => void,
): Promise<void> {
  const base = `${ENQUIRY_API}/${receipt.id}`
  for (const [n, photo] of photos.entries()) {
    const token = receipt.uploads[n]
    if (token) {
      const t = encodeURIComponent(token)
      const stored = await request(`${base}/photos/${String(n)}/full?t=${t}`, {
        method: 'PUT',
        headers: { 'content-type': photo.type },
        body: photo.full,
      })
      if (stored && photo.thumb) {
        await request(`${base}/photos/${String(n)}/thumb?t=${t}`, {
          method: 'PUT',
          headers: { 'content-type': 'image/jpeg' },
          body: photo.thumb,
        })
      }
    }
    onProgress?.(n + 1)
  }
  if (receipt.finish) {
    await request(`${base}/finish?t=${encodeURIComponent(receipt.finish)}`, { method: 'POST' })
  }
}
