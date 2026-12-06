# Code quality audit: plan and tracker

Tracker for the improve-code-quality journey over the whole monorepo. This pass is a **read-only audit**: findings and a prioritised backlog only, with no code, test or behaviour changes. The other files in this folder hold the detail:

| File                               | Holds                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------- |
| [TESTING.md](TESTING.md)           | Safety net map: what tests pin today, the gaps, characterization backlog    |
| [TECH-DEBT.md](TECH-DEBT.md)       | Debt ledger (every finding), smell inventory, proposed conventions          |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layer map, dependency-rule check, data and storage decisions, load sizing   |
| [RELIABILITY.md](RELIABILITY.md)   | Integration-point audit, health checks, query and resource findings, deploy |

The decisions already recorded in [`docs/architecture.md`](../architecture.md) are not repeated here; these files link to its sections.

## Context

- **Audited:** `origin/main` at `f8fd0b4` (6 Dec 2026). Open PRs that touch audited files: #101 (`22ac263`), #103 (`ae56996`), #104 (`0e246ad`), #105 (`fe96128`), #107 (`72076b6`). Findings cite paths and lines at `f8fd0b4`; lines may move once those PRs merge. #106 merged after the audit (`f029796`): the `AboutBlocks.tsx` findings still hold, with lines shifted by 1–3.
- **App:** Vefstjórn, the generic CMS (`packages/cms`), and the Berghald site (`sites/berghald`): Cloudflare Workers Free (10 ms CPU per request), D1, R2, the Images binding, Workers AI, Hono, React Router (SSR), Drizzle, Sentry. Pre-launch: served on the pre-launch host and PR previews, with no real visitors yet.
- **Not on `main` yet:** the quote form (Turnstile, `send_email`, the `enquiries` route: #104, #105) and Google Analytics with the consent banner (#108). They are audited from the PR diffs where noted, and otherwise listed as checks for when they merge.
- **Tests today:** 33 Vitest files (20 in `packages/cms`, 12 in `sites/berghald`, 1 in `packages/config`; unit tests, plus API-level tests on a real local D1, R2 and Images through Miniflare) and 17 Playwright specs in 4 browser projects. CI runs `lint typecheck test build` and e2e for affected packages, then a post-deploy smoke test.
- **Focus:** ranked by churn (`git log` since 17 Nov 2026), core domain and risk. Highest churn: `sites/berghald/cms.config.ts` (18 commits), `packages/cms/src/server/index.ts` (17), the `cms` and `vefstjorn` label files (13, 12), `sites/berghald/app/components/Blocks.tsx` (11), `.github/workflows/ci.yml` (11), `packages/cms/src/admin/inputs.tsx` (10). Core domain: saves, translation and the content model (`packages/cms/src/server/documents.ts`, `src/translate.ts`, `src/fields.ts`). Highest risk: the edge page cache, admin authentication, media storage and the deploy pipeline.

## Phase status

Every phase ran from its own skill (loaded from `~/.claude/skills/<slug>`), not from the fallback brief. No phase's "done" criteria can be met by an audit, since each one ends in changed code or tests. So the phases are marked deferred, with the finding IDs that carry each one forward.

| Phase                              | Skill                      | Status                                                                                                       | Artifact                        | Date       |
| ---------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------- | ---------- |
| 1 — Build the safety net (GATE)    | working-with-legacy-code   | deferred: audited, safety net mapped; no tests added (audit only). Gaps → Q10, TESTING.md backlog            | TESTING.md, TECH-DEBT.md        | 2026-12-06 |
| 2 — Make the code readable         | clean-code                 | deferred: audited (server 8/10, admin 6/10); fixes not authorised. Smells → TECH-DEBT.md                     | TECH-DEBT.md                    | 2026-12-06 |
| 3 — Apply named refactorings       | refactoring-patterns       | deferred: audited; refactorings named per smell, none applied (blocked by the gate and the audit-only scope) | TECH-DEBT.md                    | 2026-12-06 |
| 4 — Reduce complexity              | software-design-philosophy | deferred: audited; leakage → Q12, Q16, Q24; no consolidation applied                                         | TECH-DEBT.md                    | 2026-12-06 |
| 5 — Draw the architecture boundary | clean-architecture         | deferred: audited; dependency rule mostly holds, partial boundaries recorded as decisions to confirm         | ARCHITECTURE.md                 | 2026-12-06 |
| 6 — Lock in the habits             | pragmatic-programmer       | deferred: audited; conventions proposed, not yet adopted (owner decision D3)                                 | TECH-DEBT.md                    | 2026-12-06 |
| 7 — Make it survive production     | release-it                 | deferred: audited (2.5/8); remediation not authorised. Recommended for follow-up issues **before launch**    | RELIABILITY.md                  | 2026-12-06 |
| 8 — Size for real load             | system-design              | deferred: sized, far below free-tier limits; trigger numbers recorded (Q06, Q20, Q21)                        | ARCHITECTURE.md, RELIABILITY.md | 2026-12-06 |
| 9 — Get the data layer right       | ddia-systems               | deferred: isolation documented; read-then-write paths listed (Q08); locking waits until more than one editor | ARCHITECTURE.md                 | 2026-12-06 |
| Optional — Domain language         | domain-driven-design       | skipped: `GLOSSARY-MAP.md` and the two `GLOSSARY.md` files already hold the ubiquitous language              | —                               | 2026-12-06 |

Statuses: pending · in-progress · awaiting-evidence · done · deferred: reason · skipped: reason

## Top findings

Ranked by severity times likelihood, with effort. The full ledger is in [TECH-DEBT.md](TECH-DEBT.md#debt-ledger).

| #   | ID  | Finding                                                                                                                                                                                                                                                                                         | Where                                                                                    | Severity                                | Effort |
| --- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- | ------ |
| 1   | Q02 | A deploy from a checkout that has `.dev.vars` ships `ENVIRONMENT=development`: admin auth off, content reset on. Only a written convention prevents it.                                                                                                                                         | `sites/berghald/package.json` (`deploy`), `packages/cms/src/server/index.ts:118`, `:136` | High impact, low likelihood             | S      |
| 2   | Q04 | The nightly backup writes into the media bucket itself, sends no success signal, and there is no record of a test restore. Photos and videos have no second copy.                                                                                                                               | `sites/berghald/workers/backup.ts:11`, `workers/app.ts:59`                               | Medium                                  | S–M    |
| 3   | Q05 | Outbound calls with no timeout: the Access certs fetch (on every admin request after the 1 h TTL) and Workers AI. A failed cert refresh discards the still-valid cached keys.                                                                                                                   | `packages/cms/src/server/access.ts:29`, `:31`; `server/translate.ts:96`                  | Medium                                  | S      |
| 4   | Q07 | 404s and redirects are never cached, so every bot probe renders the full SSR 404 page with D1 reads, which eats into the 10 ms CPU budget.                                                                                                                                                      | `sites/berghald/workers/cache.ts:60`                                                     | Medium                                  | S      |
| 5   | Q08 | No optimistic concurrency on saves. Two tabs or two editors silently overwrite each other, and an Icelandic save rebuilds English rows from a stale read.                                                                                                                                       | `packages/cms/src/server/documents.ts:303`, `:378`; `server/library.ts:169`              | Medium (generic CMS)                    | M      |
| 6   | Q06 | Free-tier limits that bind first. `/img` makes up to 10 unique transformations per photo per month; the 5,000 cap is reached at ~450 photos in the worst case, or ~1,000 with modern browsers only. Every photo and video request is a Worker request (100k/day). The quota fallback is silent. | `packages/cms/src/server/media.ts:114-118`, `:312`, `:335`                               | Medium                                  | S      |
| 7   | Q09 | Storage cruft and cross-store orphans: abandoned video PUTs (≤ 200 MB each) with no lifecycle, R2/D1 writes that aren't atomic, and deleted photos still served from the edge cache for up to a year.                                                                                           | `server/video.ts:63`, `server/media.ts:139`, `:323`; `server/library.ts:175`             | Medium                                  | M      |
| 8   | Q10 | Safety-net gaps: e2e never runs the Access check or the page cache (development mode), the admin UI has no unit tests, and nothing checks `schema.ts` against the migrations.                                                                                                                   | `sites/berghald/playwright.config.ts:37`; `packages/cms/src/admin/*`                     | Medium                                  | M      |
| 9   | Q15 | Shallow health check (touches neither D1 nor R2), and the repo shows no uptime monitoring.                                                                                                                                                                                                      | `packages/cms/src/server/index.ts:109`                                                   | Low–Medium                              | S      |
| 10  | Q03 | CI deploys `--affected` relative to the previous push, and the concurrency group drops a pending main run when a newer push arrives. A failed or dropped run's changes then wait for the next code push to the same site.                                                                       | `.github/workflows/ci.yml:8-10`, `:15`, `:202`                                           | Low with one site; Medium with a second | S      |

**Watch item, not ranked: Q01.** The page-cache key relies on the Cache API honouring URL fragments (`workers/cache.ts:52`), which Cloudflare's docs don't state, and the unit test's stub (`cache.test.ts:31-37`) can't detect a change in that behaviour. The CI history suggests it does work: on 6 Dec two deploys three hours apart (14:18 and 17:16 UTC) both passed the post-deploy smoke test. One smoke test, on 2 Dec (run `46961579916`), did see HTML linking removed `/assets`, most likely a rollout race. Moving the key parts into the query string removes the doubt (S effort).

Also worth knowing: Q11, button links aren't checked the way the story block's link is (defence in depth: editors are behind Access), and Q12, adding a block type touches five places, one of which silently drops photos if missed.

**What is already strong:** the Access JWT check fails closed and is tested; migrations and the content shape only add, and a test enforces it; layering is clean (the CMS server never imports the admin, the admin imports server types only, and the CMS names no site in code); API tests run on a real local D1, R2 and Images; translation can never fail a save; Sentry scrubs personal data; the Images quota has a fallback; strict type-checked lint covers the whole repo.

## Key decisions

| Date       | Phase | Decision                                                                                 | Rationale                                                                                          |
| ---------- | ----- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 2026-12-06 | all   | Audit only: no code, test or behaviour changes; one docs-only PR under `docs/quality/`   | Owner decision (task brief)                                                                        |
| 2026-12-06 | all   | Intake and sign-offs skipped; answers taken from the brief and checked against the code  | Owner decision (task brief)                                                                        |
| 2026-12-06 | 1     | Bugs found while characterizing are logged, never fixed in place                         | Skill rule: callers may rely on the quirk; fix as a separate change                                |
| 2026-12-06 | 7     | Security findings are written without reproduction steps                                 | Public repo; each one is already implied by public docs (`docs/architecture.md` §13)               |
| 2026-12-06 | 8     | No scaling machinery; each move deferred with its trigger number                         | Pre-launch local-business load is 2–3 orders of magnitude below free-tier limits (ARCHITECTURE.md) |
| 2026-12-06 | 9     | No locking added yet; the read-then-write paths are listed with a conditional-update fix | One editor per site today (`documents.ts:151` records the same trade-off for slugs)                |
| 2026-12-06 | 5     | Recommend keeping Drizzle in `src/server/*` (no repository ports)                        | D1 is the only datastore; pure rules already live outside it and are tested without a DB (YAGNI)   |

## Recommended follow-up work

| Phases                        | Turn into                                                                                     | Findings                          | When                               |
| ----------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------- |
| 7 (release-it)                | One issue "Pre-launch hardening" under #24, one worker                                        | Q02, Q04, Q05, Q07, Q15, Q01, Q03 | Before launch                      |
| 1 (safety net)                | One issue / worker task: production-mode e2e smoke, schema drift check in CI, coverage report | Q10                               | Before launch; before Q08 or Q12   |
| 9 + 5 (data, generic CMS)     | One issue: optimistic concurrency on saves and media deletes                                  | Q08                               | Before a second editor or site     |
| 8 (sizing) + 7 (steady state) | One issue: media sweeper, image-cache purge on delete, quota logging                          | Q06, Q09, Q14                     | Before entering real content (#48) |
| 6 (habits)                    | A small PR to `CODING_STANDARDS.md` once the owner picks conventions (D3)                     | Conventions C1–C8                 | Any time                           |
| 2–4 (readability, structure)  | No issues: fold into the next feature that touches each file (preparatory refactoring)        | Q12, Q13, Q16, Q24                | On next touch                      |

## Decisions for the owner

- **D1 — Q01: verify or just fix?** Either an agent checks it on a PR preview, which caches like production: save one text through the service token, then reload, a write on preview data only. Or the key parts simply move into the query string (S), which needs no check. Recommendation: the fix, inside the hardening issue.
- **D2 — Security findings in a public repo.** Q02, Q05 and Q11 are written without reproduction steps, and Q02 is already described in `docs/architecture.md` §13. Opening this PR publishes them. Recommendation: keep them. If you'd rather not, say so; a follow-up commit removes them before the merge, but they stay in the PR history.
- **D3 — Adopt conventions C1–C8** ([TECH-DEBT.md](TECH-DEBT.md#proposed-conventions)) into `CODING_STANDARDS.md`: all, some or none.
- **D4 — Backups in their own bucket** (Q04): it needs a new R2 bucket and lifecycle rule in the dashboard, still within the free tier.
- **D5 — Uptime monitoring** (Q15): `docs/architecture.md` §11 plans one, but nothing in the repo shows it exists. Which service, and on which host before launch?

## Next actions

- [ ] Owner answers D1–D5 (owner)
- [ ] Open the follow-up issues above, linking this folder (orchestrator, after D1–D2)
- [ ] Re-check finding lines after #101, #103–#107 merge (next worker that touches `server/index.ts` or `workers/app.ts`)
- [ ] Review #104 and #105 against the RELIABILITY.md "open PR" rows before merging (reviewer of those PRs)
- [ ] Read `GalleryInput.tsx` and `MediaScreen.tsx` before choosing their refactorings (Q13: sized from their declarations only)
