// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MediaInfo } from '../media'
import { type AdminApi, ApiError } from './api'
import { UploadError, uploadImage, uploadVideo } from './upload'

/*
 * The retry and the error mapping in upload.ts are private, so they're pinned through the two
 * public entry points with a fake API. They are also what the slow WebKit runs used to be the
 * only check for.
 */

const media: MediaInfo = { id: 'm1', width: 100, height: 80, lqip: null, alt: '' }

/** A fake API whose calls are all spies; `overrides` set what each one does. */
function fakeApi(overrides: Partial<Record<keyof AdminApi, unknown>> = {}) {
  const api = {
    uploadMaster: vi.fn(() => Promise.resolve(media)),
    uploadRaw: vi.fn(() => Promise.resolve({ id: 'raw1' })),
    makeMaster: vi.fn(() => Promise.resolve(media)),
    videoTicket: vi.fn(),
    completeVideo: vi.fn(),
    ...overrides,
  }
  return api as typeof api & AdminApi
}

const heic = () => new File(['x'], 'IMG_1.HEIC', { type: 'image/heic' })

/** A File that claims `size` bytes without allocating them. */
function sized(file: File, size: number) {
  Object.defineProperty(file, 'size', { value: size })
  return file
}

/** Runs `promise` to its rejection while fake timers pass `ms`, and returns the error. */
async function failure(promise: Promise<unknown>, ms = 0): Promise<UploadError> {
  const settled = promise.then(
    () => {
      throw new Error('expected the upload to fail')
    },
    (err: unknown) => err,
  )
  await vi.advanceTimersByTimeAsync(ms)
  const err = await settled
  expect(err).toBeInstanceOf(UploadError)
  return err as UploadError
}

beforeEach(() => {
  vi.useFakeTimers()
  // A browser that can't decode the file: uploadImage then takes the HEIC path.
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('cannot decode')))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('uploadImage: a HEIC the browser cannot decode', () => {
  it('sends the file as it is, then asks the Worker for the master', async () => {
    const api = fakeApi()
    const file = heic()
    await expect(uploadImage(api, file)).resolves.toBe(media)
    expect(api.uploadRaw).toHaveBeenCalledWith(file)
    expect(api.makeMaster).toHaveBeenCalledWith('raw1')
  })

  it('retries a 503 after 1 s, then 2 s, and returns what the third try gives', async () => {
    const api = fakeApi({
      uploadRaw: vi
        .fn()
        .mockRejectedValueOnce(new ApiError(503, null))
        .mockRejectedValueOnce(new ApiError(503, null))
        .mockResolvedValue({ id: 'raw1' }),
    })
    const done = uploadImage(api, heic())
    await vi.advanceTimersByTimeAsync(999)
    expect(api.uploadRaw).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(api.uploadRaw).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1999)
    expect(api.uploadRaw).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toBe(media)
    expect(api.uploadRaw).toHaveBeenCalledTimes(3)
  })

  it('retries makeMaster on its own, too', async () => {
    const api = fakeApi({
      makeMaster: vi.fn().mockRejectedValueOnce(new ApiError(503, null)).mockResolvedValue(media),
    })
    const done = uploadImage(api, heic())
    await vi.advanceTimersByTimeAsync(1000)
    await expect(done).resolves.toBe(media)
    expect(api.uploadRaw).toHaveBeenCalledTimes(1)
    expect(api.makeMaster).toHaveBeenCalledTimes(2)
  })

  it('gives up after three tries and reports the status and the Worker’s error', async () => {
    const api = fakeApi({
      uploadRaw: vi.fn(() => Promise.reject(new ApiError(503, { error: 'busy' }))),
    })
    const err = await failure(uploadImage(api, heic()), 3000)
    expect(api.uploadRaw).toHaveBeenCalledTimes(3)
    expect(err).toMatchObject({ code: 'failed', detail: '503 busy' })
  })

  it('does not retry any other status', async () => {
    const api = fakeApi({
      uploadRaw: vi.fn(() => Promise.reject(new ApiError(500, { error: 'boom' }))),
    })
    const err = await failure(uploadImage(api, heic()))
    expect(api.uploadRaw).toHaveBeenCalledTimes(1)
    expect(err).toMatchObject({ code: 'failed', detail: '500 boom' })
  })

  it('maps 413 to tooBig and 415 to unsupported', async () => {
    const tooBig = fakeApi({
      uploadRaw: vi.fn(() => Promise.reject(new ApiError(413, { error: 'tooLarge' }))),
    })
    expect(await failure(uploadImage(tooBig, heic()))).toMatchObject({
      code: 'tooBig',
      detail: '413 tooLarge',
    })
    const unsupported = fakeApi({
      makeMaster: vi.fn(() => Promise.reject(new ApiError(415, null))),
    })
    expect(await failure(uploadImage(unsupported, heic()))).toMatchObject({
      code: 'unsupported',
      detail: '415',
    })
  })

  it('maps anything that is not an API error to failed, named by its class', async () => {
    const api = fakeApi({ uploadRaw: vi.fn(() => Promise.reject(new TypeError('offline'))) })
    expect(await failure(uploadImage(api, heic()))).toMatchObject({
      code: 'failed',
      detail: 'TypeError',
    })
  })

  it('refuses a file over the binding limit without sending it', async () => {
    const api = fakeApi()
    const big = sized(heic(), 20 * 1024 * 1024 + 1)
    expect(await failure(uploadImage(api, big))).toMatchObject({ code: 'tooBig' })
    expect(api.uploadRaw).not.toHaveBeenCalled()
  })
})

describe('uploadImage: a file the browser cannot decode and that is not HEIC', () => {
  it('is unsupported, and nothing is sent', async () => {
    const api = fakeApi()
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
    expect(await failure(uploadImage(api, file))).toMatchObject({ code: 'unsupported' })
    expect(api.uploadRaw).not.toHaveBeenCalled()
    expect(api.uploadMaster).not.toHaveBeenCalled()
  })

  it('goes down the HEIC path by file name when the browser gives no type', async () => {
    const api = fakeApi()
    await uploadImage(api, new File(['x'], 'IMG_2.heif'))
    expect(api.uploadRaw).toHaveBeenCalledTimes(1)
  })
})

describe('uploadImage: a photo the browser decodes', () => {
  it('uploads the browser-made master, and retries it on a 503', async () => {
    const bitmap = { width: 4000, height: 3000, close: vi.fn() }
    vi.stubGlobal('createImageBitmap', () => Promise.resolve(bitmap))
    const drawn: number[][] = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage: (_: unknown, ...rest: number[]) => drawn.push(rest),
        }) as unknown as CanvasRenderingContext2D,
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['webp'], { type: 'image/webp' }))
    })
    const uploadMaster = vi
      .fn<(file: File) => Promise<MediaInfo>>()
      .mockRejectedValueOnce(new ApiError(503, null))
      .mockResolvedValue(media)
    const api = fakeApi({ uploadMaster })
    const done = uploadImage(api, new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await vi.advanceTimersByTimeAsync(1000)
    await expect(done).resolves.toBe(media)
    expect(uploadMaster).toHaveBeenCalledTimes(2)
    const sent = uploadMaster.mock.calls[1]?.[0]
    expect(sent).toMatchObject({ name: 'a.jpg', type: 'image/webp' })
    // Shrunk to at most 2560 px on the long side, and the bitmap is released.
    expect(drawn[0]).toEqual([0, 0, 2560, 1920])
    expect(bitmap.close).toHaveBeenCalled()
  })
})

describe('uploadVideo', () => {
  const mp4 = () => new File(['x'], 'klipp.mp4', { type: 'video/mp4' })

  beforeEach(() => {
    // jsdom can't play video: its metadata never loads, so probing gives up after 8 s.
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  })

  it('refuses a file that is not an MP4, and one over the size limit, before any request', async () => {
    const api = fakeApi()
    expect(
      await failure(uploadVideo(api, new File(['x'], 'a.mov', { type: 'video/quicktime' }))),
    ).toMatchObject({ code: 'videoType' })
    expect(await failure(uploadVideo(api, sized(mp4(), 200 * 1024 * 1024 + 1)))).toMatchObject({
      code: 'videoTooBig',
    })
    expect(api.videoTicket).not.toHaveBeenCalled()
  })

  it('maps 413 and 415 from the ticket to videoTooBig and videoType', async () => {
    for (const [status, code] of [
      [413, 'videoTooBig'],
      [415, 'videoType'],
    ] as const) {
      const api = fakeApi({ videoTicket: vi.fn(() => Promise.reject(new ApiError(status, null))) })
      expect(await failure(uploadVideo(api, mp4()), 8000)).toMatchObject({ code })
    }
  })

  it('maps any other failure to videoFailed with its detail', async () => {
    const api = fakeApi({
      videoTicket: vi.fn(() => Promise.reject(new ApiError(500, { error: 'noVideoUpload' }))),
    })
    expect(await failure(uploadVideo(api, mp4()), 8000)).toMatchObject({
      code: 'videoFailed',
      detail: '500 noVideoUpload',
    })
  })
})
