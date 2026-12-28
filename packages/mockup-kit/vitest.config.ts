import preset from '@norduo/config/vitest'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  preset,
  defineConfig({
    test: {
      // Tests that need a browser are in e2e/: CI's check job has none, its e2e job does.
      include: ['src/**/*.test.ts'],
    },
  }),
)
