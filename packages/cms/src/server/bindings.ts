/**
 * Every binding, variable and secret the CMS reads from a site's Worker. Modules that need
 * only some of them `Pick` those, so each one is typed and described here alone.
 */
export interface CmsBindings {
  DB: D1Database
  /** Photos and videos; an enquiry's photos live under `enquiries/<id>/`. */
  MEDIA: R2Bucket
  /** Cloudflare Images: master conversion, blurred previews and `/img` widths. */
  IMAGES?: ImagesBinding
  /**
   * Only "development" turns the Cloudflare Access check off, may skip Turnstile and prints
   * mail instead of sending it; anything else, or none, keeps all of that on.
   */
  ENVIRONMENT?: string
  /** Cloudflare Access team domain, e.g. "norduo.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string
  /** AUD tag of the site's Access application. */
  ACCESS_AUD?: string
  /** Workers AI: machine translation of translatable fields after a save. */
  AI?: Ai
  /** "fake" translates with `fakeTranslator` (local development and e2e, which have no AI). */
  TRANSLATOR?: string
  /** Name of the bucket behind `MEDIA`: videos are PUT to it through R2's S3 API. */
  R2_BUCKET?: string
  /** The bucket's jurisdiction, e.g. "eu", if it was created in one. */
  R2_JURISDICTION?: string
  /** Secrets for presigned video uploads: the account and a bucket-scoped R2 token (Object Read & Write). */
  R2_ACCOUNT_ID?: string
  R2_ACCESS_KEY_ID?: string
  R2_SECRET_ACCESS_KEY?: string
  /** Quote-form enquiries: the `send_email` binding. Without it nothing is sent (the status stays `failed`). */
  EMAIL?: SendEmail
  /** Sender of the enquiry notification, e.g. "Berghald <fyrirspurnir@mail.example.com>". */
  ENQUIRY_FROM?: string
  /** Turnstile secret (`wrangler secret put TURNSTILE_SECRET`). Required outside development. */
  TURNSTILE_SECRET?: string
  /** Signs upload tokens and the links in the email (`wrangler secret put ENQUIRY_SECRET`). */
  ENQUIRY_SECRET?: string
  /** Signs draft preview links (Forskoða). Without it no preview link is made or accepted. */
  PREVIEW_SECRET?: string
  /** Service binding to Norduo's billing Worker. Without it there is no subscription screen. */
  BILLING?: Fetcher
  /**
   * Local dev and e2e only: billing's public side (the card page), which the site serves under
   * `/__dev/pay` because there is no pay.norduo.com there. Never bound in production.
   */
  BILLING_PAY?: Fetcher
}
