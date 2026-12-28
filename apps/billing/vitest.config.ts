import { readFile } from 'node:fs/promises'

import preset from '@norduo/config/vitest'
import { defineConfig, mergeConfig, type Plugin } from 'vitest/config'

/** Wrangler gives an imported `.bin` as an ArrayBuffer; this does the same under Vitest. */
const binary: Plugin = {
  name: 'bin',
  async load(id) {
    if (!id.endsWith('.bin')) return null
    const base64 = (await readFile(id)).toString('base64')
    return `export default Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0)).buffer`
  },
}

export default mergeConfig(
  preset,
  defineConfig({
    plugins: [binary],
    test: {
      include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    },
  }),
)
