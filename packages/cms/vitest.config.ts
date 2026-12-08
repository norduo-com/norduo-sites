import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // The image and video tests run Sharp and Miniflare; on CI runners some take about 5 s,
    // Vitest's default, which failed the main runs after #59 and #68.
    testTimeout: 20_000,
    // `pnpm --filter @norduo/cms test:coverage`. Reported only, never a gate: no thresholds.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
      reporter: ['text-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
})
