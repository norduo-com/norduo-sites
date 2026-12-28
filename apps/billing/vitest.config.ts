import { readFile } from 'node:fs/promises'

import { defineConfig, type Plugin } from 'vitest/config'

/** Wrangler gives an imported `.bin` as an ArrayBuffer; this does the same under Vitest. */
const binary: Plugin = {
  name: 'bin',
  async load(id) {
    if (!id.endsWith('.bin')) return null
    const base64 = (await readFile(id)).toString('base64')
    return `export default Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0)).buffer`
  },
}

export default defineConfig({
  plugins: [binary],
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    // Miniflare's D1 takes a few seconds to start on CI runners.
    testTimeout: 20_000,
    // It starts in `beforeAll`, so the hook needs longer too, or the whole file is skipped.
    hookTimeout: 60_000,
  },
})
