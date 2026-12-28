/** The header Cloudflare Access puts its signed token in. */
export const ACCESS_HEADER = 'cf-access-jwt-assertion'

/** Where the e2e server leaves the token the specs sign in with, relative to the app. */
export const TOKEN_FILE = '.wrangler/e2e/token'
