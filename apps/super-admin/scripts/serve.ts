/*
 * The e2e server: the built super admin in front of billing, with many invented clients.
 * Playwright starts it after `pnpm build`, and the specs sign in with the token it writes.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { TOKEN_FILE } from '../e2e/token'
import { startLocal } from './local'

const port = Number(process.env.E2E_PORT ?? 4180)
const { url, token } = await startLocal({ port, seed: 'many' })

const file = join(import.meta.dirname, '..', TOKEN_FILE)
await mkdir(dirname(file), { recursive: true })
await writeFile(file, token)
// Playwright waits for this line: the port opens before the data is in.
console.log(`Ready on ${String(url)}`)
