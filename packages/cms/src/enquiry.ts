import { z } from 'zod'

/** The Turnstile widget's action; the server only accepts tokens made for it. */
export const TURNSTILE_ACTION = 'quote'

/**
 * The body of `POST /enquiries`, shared by the API and the form in the browser. Limits keep
 * a bot from filling D1 and the mailbox.
 */
export function enquirySchema(locales: readonly string[]) {
  const line = (max: number) => z.string().trim().max(max)
  return z.object({
    name: line(100).min(1),
    email: z.string().trim().max(200).pipe(z.email()),
    phone: line(40).optional(),
    service: line(100).optional(),
    message: line(4000).min(1),
    locale: z.enum(locales as [string, ...string[]]),
    answers: z.record(line(60), line(500)).refine((a) => Object.keys(a).length <= 20),
    /** Turnstile's response token. */
    token: z.string().min(1).max(2048),
    /** How many photos will follow (each its own PUT, then a finish call). */
    photos: z.number().int().min(0).max(MAX_PHOTOS).optional(),
  })
}

/** Where the public enquiry routes are mounted (the site mounts the CMS API at `/api/cms`). */
export const ENQUIRY_API = '/api/cms/enquiries'

/** Photos on a quote form (issue #45, decisions on #13). */
export const MAX_PHOTOS = 10
/** A photo the browser can't decode, e.g. HEIC, goes up as it is, up to this size. */
export const MAX_RAW_PHOTO_BYTES = 8 * 1024 * 1024
/** Each original may be this big before the browser shrinks it. */
export const MAX_ORIGINAL_BYTES = 20 * 1024 * 1024
/** Longest edge of the stored photo and of its thumbnail. */
export const PHOTO_EDGE = 2048
export const THUMB_EDGE = 400
export const MAX_THUMB_BYTES = 200 * 1024

/** Retention (lög nr. 150/2007, privacy policy): an enquiry 12 months, a job 4 years from marking. */
export const ENQUIRY_MONTHS = 12
export const JOB_YEARS = 4
