/*
 * `pnpm --filter @norduo/super-admin dev [clients|many|empty]`: the app with hot reload, in
 * front of the built billing Worker and invented clients. The dev server signs every request
 * to billing with a local token; the deployed app has no such thing.
 */
import { join } from 'node:path'

import { isAdminSeed } from '@norduo/billing/admin-seed'
import { createServer } from 'vite'

import { ACCESS_HEADER } from '../e2e/token'
import { startLocal } from './local'

const seed = process.argv[2] ?? 'clients'
if (!isAdminSeed(seed)) throw new Error(`Unknown data "${seed}": clients, many or empty`)

// Any free port: only the dev server talks to it.
const { url, token } = await startLocal({ port: 0, seed })

const vite = await createServer({
  root: join(import.meta.dirname, '..'),
  server: {
    proxy: {
      // The host stays the dev server's, so it matches the Origin the Worker checks on changes.
      '/api': { target: url.origin, headers: { [ACCESS_HEADER]: token } },
    },
  },
})
await vite.listen()
vite.printUrls()
