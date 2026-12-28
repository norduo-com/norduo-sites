export interface Env {
  DB: D1Database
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
   * Which payment provider the card page talks to. Only "fake" exists: the real Revolut
   * implementation comes with the sandbox connection (#226), and without a value the card page
   * refuses to open.
   */
  GATEWAY?: string
}
