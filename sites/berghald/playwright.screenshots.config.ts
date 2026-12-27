import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { defineConfig, devices } from '@playwright/test'

import base from './playwright.config'

/*
 * `pnpm screenshots:admin`: pictures of Vefstjórn's states, to compare with the prototype
 * (docs/ops.md, Admin screenshots). The e2e server and its seed, but not a test: CI doesn't
 * run it.
 */

// A new directory per run, outside the repo. Set here so the workers inherit it.
process.env.SCREENSHOTS_DIR ??= mkdtempSync(join(tmpdir(), 'vefstjorn-screenshots-'))

export default defineConfig({
  ...base,
  testDir: './e2e-screenshots',
  // One after another: the Áskrift states rewrite one local billing database.
  fullyParallel: false,
  projects: [{ name: 'admin', use: { ...devices['Desktop Chrome'] } }],
})
