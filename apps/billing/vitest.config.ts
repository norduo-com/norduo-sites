import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Miniflare's D1 takes a few seconds to start on CI runners.
    testTimeout: 20_000,
  },
})
