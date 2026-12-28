# norduo-sites

Monorepo for Norduo client websites and **Vefstjórn**, the shared CMS. The first site is **Berghald** (berghald.is), an Icelandic landscaping company: gardens, paving, stone walls and a crane truck. The site is in Icelandic first, with English second.

Read `docs/architecture.md` before making structural decisions. It records what has already been decided and why.

## Rules

- **The CMS is generic.** `packages/cms` must never know about a specific site's pages, fields or wording. Site-specific things go in `sites/<name>/cms.config.ts` or the site's own components.
- **Sites never share data.** Each site has its own Worker, D1 database and R2 bucket.
- **Sites run on Cloudflare's free tier, with no paid server.** Mind the 10 ms CPU limit per request on Workers Free. The one exception is billing (`apps/billing`), which runs on Workers Paid; sites reach it only through a service binding, and it isn't deployed yet (`docs/ops.md`, Billing).
- **Wording is Icelandic.** Use Icelandic for all user-facing text in the site and the admin. Code, comments and commit messages are in English.
- **This is a public repo.** Never commit secrets, `.dev.vars`, client photos or personal data. Content lives in D1 and R2. Test fixtures and examples use invented wording, never text from mock-ups or private folders. Private text removed from an unpushed commit needs that commit rewritten before pushing: a follow-up commit still publishes it. Git hooks refuse strings on a private list kept outside the repo, in staged changes and commit messages (`packages/config/check-private-strings.sh`); don't bypass them.
- Spacing and radius come from the tokens in `docs/spacing-system.md`; `pnpm lint` flags arbitrary values in sites.
- Before building or changing Berghald UI (colours, type, sections, buttons, motion), read `sites/berghald/DESIGN.md`.
- Before building or changing Vefstjórn UI, read `packages/cms/DESIGN.md`.
- Before making or changing a design mock-up, prototype or email design, or building a screen from one, read `docs/agents/design-mockups.md`.

## Commands

```sh
pnpm check                              # lint + typecheck + unit tests + Prettier, all packages
pnpm --filter <package> lint            # run on the package you touch as you go
pnpm --filter berghald dev              # site at :5173, admin at /vefstjorn
pnpm build --filter berghald --output-logs=errors-only # the site build, printing its log only if it fails
pnpm test:e2e --filter berghald         # Playwright (turbo builds first), then the production-mode smoke (e2e-production/), also when the first fails
pnpm --filter berghald e2e media.spec   # builds, then runs the named specs (bare `playwright test` runs the last build)
pnpm --filter berghald e2e subscription --no-deps # the Áskrift spec; without --no-deps the whole suite runs first
E2E_WORKERS=2 pnpm --filter berghald e2e media.spec # fewer Playwright workers on a busy machine (test:e2e reads it too)
E2E_WAIT=0 pnpm --filter berghald e2e media.spec # one spec now, not waiting for another worktree's browser run
pnpm --filter berghald screenshots:admin # pictures of Vefstjórn's screens and every Áskrift state (docs/ops.md, Admin screenshots)
sh packages/config/awake.sh <command>   # keep the Mac awake for one package's test run (check and the browser runs already do)
pnpm --filter @norduo/cms test:coverage # coverage report for the CMS (reported only, no threshold)
pnpm --filter @norduo/mockup-kit test:e2e # the mock-up kit's in-page checker (pnpm check does not cover it)
pnpm --filter berghald db:migrate:local
pnpm --filter berghald billing:seed failed1 # local Áskrift data (states: docs/ops.md, Billing)
pnpm --filter berghald db:migrate:preview # the PR-preview D1 (CI also runs it)
pnpm --filter @norduo/cms db:generate   # after editing src/db/schema.ts
pnpm --filter @norduo/billing db:generate # after editing apps/billing/src/db/schema.ts
UPDATE_CONTENT_SHAPE=1 pnpm --filter berghald test  # after adding fields to cms.config.ts
```

Run `pnpm check` before calling work done. On macOS it waits by itself while another worktree's check runs, so don't wrap it in `lockf`. Write Playwright locators with `exact: true` or a RegExp from the start.

Browser runs (`e2e`, `test:e2e`, `screenshots:admin`) take turns across worktrees, apart from `pnpm check` (`packages/config/browser-turn.sh`). Specs use Node only, no system programs: CI runs them in the Playwright image, where a spec that called `unzip` failed.

Before opening a PR, commit, then run `code-review medium <your-branch>` with the built-in `code-review` skill (not `mattpocock-skills:code-review`): a lower effort does not check the rules in this file. The target is what gets reviewed, compared with `origin`'s default branch: `origin/main` as the target is compared with itself and returns no findings, and a branch's diff leaves out uncommitted work. A stacked PR is reviewed by number instead (`docs/agents/issue-tracker.md`). Every review of a diff also applies `CODING_STANDARDS.md`.

Logs, R2, D1, the PR preview URL, getting past Access, reviewer permissions and the Cloudflare MCP: `docs/ops.md`. CI runs lint, typecheck, test, build and e2e only for affected packages (Turborepo `--affected`) on PRs, and for every package on `main`.

## Stack

TypeScript is pinned to 6: typescript-eslint doesn't support 7 yet. Sentry uses `@sentry/cloudflare` on the Worker and `@sentry/react` in Vefstjórn only; settings are in `sites/<name>/app/sentry.ts`.

These are planned but not installed yet; add each with the feature that needs it: TanStack Query, React Hook Form, React Three Fiber, Turnstile.

Motion (scroll effects, `motion/react`) and Lenis (smooth scrolling) are in the public site only (`app/components/PageMotion.tsx`); both start after hydration and stay off for `prefers-reduced-motion`, so SSR output is the plain page.

## Labels

- Don't add user-facing text inline in components or `cms.config.ts` (older inline strings move to files as their screens are rebuilt). Strings come from react-i18next namespaces: `vefstjorn` (`packages/cms/src/admin/locales`), `cms` and `site` (`sites/<name>/locales`).
- `cms` keys follow config paths, e.g. `collections.equipment.label`, then site-wide `fields.<f>.label`. `pnpm check` fails on a missing `is` label or on `site` keys that differ between `is` and `en`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `norduo-com/norduo-sites`, via the `gh` CLI. The repo is public: tickets hold build decisions only, never client data. Read issues with the `--json` command in `docs/agents/issue-tracker.md` (`gh issue view --comments` prints nothing here), and follow it before opening a PR.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Multi-context: `GLOSSARY-MAP.md` points to `packages/cms/GLOSSARY.md` and `sites/berghald/GLOSSARY.md`. Written in English, with Icelandic UI labels noted per term. See `docs/agents/domain.md`.
