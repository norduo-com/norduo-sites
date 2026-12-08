// Runtime secrets aren't in wrangler.jsonc, so `wrangler types` doesn't list them.
interface Env {
  /** DSN of the site's Worker project in Sentry (`wrangler secret put SENTRY_DSN`). Unset: off. */
  SENTRY_DSN?: string
  /** DSN of the site's Vefstjórn project in Sentry (`wrangler secret put SENTRY_ADMIN_DSN`). */
  SENTRY_ADMIN_DSN?: string
  /** Turnstile secret of the quote form (`wrangler secret put TURNSTILE_SECRET`). */
  TURNSTILE_SECRET?: string
  /** Signs enquiry photo uploads and the links in the email (`wrangler secret put ENQUIRY_SECRET`). */
  ENQUIRY_SECRET?: string
  /** Google Analytics 4 measurement ID (`G-…`), public, a var in wrangler.jsonc. Unset: no analytics. */
  GA_MEASUREMENT_ID?: string
  /** Signs draft preview links (`wrangler secret put PREVIEW_SECRET`). Unset: no preview. */
  PREVIEW_SECRET?: string
}
