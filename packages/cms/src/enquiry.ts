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
  })
}
