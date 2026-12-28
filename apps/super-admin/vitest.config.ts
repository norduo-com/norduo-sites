import preset from '@norduo/config/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  preset,
  defineConfig({
    test: {
      include: ['src/**/*.test.ts', 'worker/**/*.test.ts'],
    },
  }),
)
