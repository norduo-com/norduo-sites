import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Tests that need a browser are in e2e/: CI's check job has none, its e2e job does.
    include: ['src/**/*.test.ts'],
    testTimeout: 20_000,
  },
})
