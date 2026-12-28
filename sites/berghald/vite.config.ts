import { existsSync } from 'node:fs'

import { cloudflare, type PluginConfig } from '@cloudflare/vite-plugin'
import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

import { billingDevStates } from './scripts/billing-dev.ts'

/*
 * Billing runs beside the site in local dev and e2e only, the checkouts that have .dev.vars
 * (deploys refuse those: scripts/predeploy.sh). wrangler.jsonc has no BILLING binding, since
 * a deploy that binds a Worker which isn't deployed fails. docs/ops.md, Billing.
 */
const hasDevVars = existsSync(new URL('.dev.vars', import.meta.url))
const localBilling: Pick<PluginConfig, 'config' | 'auxiliaryWorkers'> = hasDevVars
  ? {
      config: (worker) => {
        const services = (worker.services ?? []).filter(
          (s) => s.binding !== 'BILLING' && s.binding !== 'BILLING_PAY',
        )
        worker.services = [
          ...services,
          // Áskrift's private routes, by name; the public entry is the card page, which the
          // site serves under /__dev/pay for as long as pay.norduo.com doesn't exist.
          { binding: 'BILLING', service: 'norduo-billing', entrypoint: 'Internal' },
          { binding: 'BILLING_PAY', service: 'norduo-billing' },
        ]
      },
      auxiliaryWorkers: [
        {
          configPath: '../../apps/billing/wrangler.jsonc',
          // Local only, like the binding: the fake card provider for the card page and for
          // charges, a secret for its links, and an invented seller, without which billing asks
          // for no money.
          config: {
            vars: {
              GATEWAY: 'fake',
              DAILY_CHARGE: 'fake',
              LINK_SECRET: 'local-link-secret',
              SELLER: JSON.stringify({
                name: 'Test ApS',
                address: 'Testgade 1',
                cvr: '00000000',
                email: 'hi@example.com',
                website: 'example.com',
              }),
            },
          },
        },
      ],
    }
  : {}

export default defineConfig({
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      // No remote bindings: AI would need a Cloudflare login, which CI's e2e job doesn't have.
      // Locally, translation uses the fake translator (TRANSLATOR=fake in .dev.vars).
      remoteBindings: false,
      // e2e runs keep their own local D1 and R2 (see playwright.config.ts).
      persistState: process.env.E2E_STATE ? { path: process.env.E2E_STATE } : true,
      ...localBilling,
    }),
    tailwindcss(),
    reactRouter(),
    // The state picker on Áskrift, for `vite dev` only (scripts/billing-dev.ts).
    ...(hasDevVars
      ? [billingDevStates({ persistTo: process.env.E2E_STATE ?? '.wrangler/state' })]
      : []),
  ],
  resolve: { tsconfigPaths: true },
  // For Sentry. scripts/sourcemaps.sh uploads the maps and deletes them before deploy.
  build: { sourcemap: true },
})
