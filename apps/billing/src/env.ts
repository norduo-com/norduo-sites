import type { Mailer } from './mailer'

export interface Env {
  DB: D1Database
  /** The invoice PDFs. */
  INVOICES?: R2Bucket
  /** Cloudflare Email Service's `send_email` binding. */
  EMAIL?: Mailer
  /**
   * "live" makes the daily job charge through `GATEWAY` and send; "fake" does the same with the
   * fake provider, for local runs. Anything else, or nothing, is a dry run.
   */
  DAILY_CHARGE?: string
  /** Who invoices are from, as JSON (`documents/seller.ts`). A Worker secret. */
  SELLER?: string
  /** Revolut Merchant API secret key, a Worker secret; used when `GATEWAY` is "revolut". */
  REVOLUT_SECRET_KEY?: string
  /** "https://merchant.revolut.com", or the sandbox's address. */
  REVOLUT_API_URL?: string
  /**
   * The webhook's signing secret ("wsk_…"), a Worker secret. Without it the webhook refuses
   * every request.
   */
  REVOLUT_WEBHOOK_SECRET?: string
  /**
   * Signs the links to the card page (and the fake provider's receipts). Without it no link is
   * made or accepted. A Worker secret in production; a local-only value in dev and e2e.
   */
  LINK_SECRET?: string
  /**
   * Where the card page is served, e.g. "https://pay.norduo.com". Unset locally, where the
   * site's dev server serves the page itself and says where.
   */
  PAY_BASE_URL?: string
  /**
   * Which payment provider is talked to. "fake" (or "fake-hold") is the card page's stand-in.
   * "revolut" is for the daily job: the card page's real side comes with the sandbox
   * connection (#226), and until then it refuses to open without the fake.
   */
  GATEWAY?: string
}
