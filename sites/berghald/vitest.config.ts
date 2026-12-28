import preset from '@norduo/config/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

// Unit/component tests run in jsdom without the Cloudflare/React Router plugins.
export default mergeConfig(
  preset,
  defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
      environment: 'jsdom',
      include: ['app/**/*.test.{ts,tsx}', 'workers/**/*.test.ts', 'scripts/**/*.test.ts'],
    },
  }),
)
