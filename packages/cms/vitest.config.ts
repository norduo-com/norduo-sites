import preset from '@norduo/config/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  preset,
  defineConfig({
    test: {
      include: ['src/**/*.test.{ts,tsx}'],
      // `pnpm --filter @norduo/cms test:coverage`. Reported only, never a gate: no thresholds.
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
        reporter: ['text-summary', 'html'],
        reportsDirectory: 'coverage',
      },
    },
  }),
)
