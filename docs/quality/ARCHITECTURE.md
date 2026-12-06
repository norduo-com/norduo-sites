# Architecture audit

Phases 5, 8 and 9 of the audit (clean-architecture, system-design, ddia-systems). It checks the code on `main` at `f8fd0b4` against the decisions in [`docs/architecture.md`](../architecture.md), which stays the source of truth; this file only records how well the code follows them and what to watch. Finding IDs (Qnn) are in [TECH-DEBT.md](TECH-DEBT.md#debt-ledger).

## System context

The system is described in `docs/architecture.md` §1–§4: one Worker per site (React Router SSR, Hono API at `/api/cms`, `/img`, `/video`, a nightly cron), with D1, R2, the Images binding and Workers AI as bindings and Cloudflare Access in front of the admin.

**Load reality (Phase 8).** Pre-launch, no real visitors. Sized for a small local business site after launch, with ads possible later (`docs/architecture.md` §11):

| Quantity                      | Assumption                                                                        | Estimate                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Page views                    | 200/day typical, 2,000/day on an ad campaign                                      | 0.002–0.02 req/s average; peak ×5 ≈ 0.1 req/s                                                   |
| Worker requests per page view | 1 HTML + `.data`/`__manifest` on navigation + 10–15 `/img` (+ `/video`)           | ~15–20 (static `/assets` are served without the Worker)                                         |
| Worker requests/day           | 200–2,000 views × ~20, plus bots                                                  | 4k–40k of the **100k/day** free limit                                                           |
| D1 reads                      | 1 row per request (`content_version`), ~10 queries per uncached render            | well under the **5M rows/day** free limit                                                       |
| D1 storage                    | ~40 documents × 2 locales × ~5 KB, plus media rows                                | < 5 MB of **5 GB**                                                                              |
| R2 storage                    | 300–500 photo masters × ~0.3 MB; videos ≤ 200 MB each; backups ~0.5 MB/night × 90 | photos ~150 MB; **videos dominate**: 10 GB holds ~50 maximum-size videos                        |
| Image transformations/month   | 10 unique per photo (`media.ts:114-118`) + 1–2 at upload                          | 5,000 limit reached at **~450 photos** worst case, ~1,000 if every browser takes modern formats |
| Uncached SSR renders          | every page once per data centre after each save, deploy or season turn            | dominated by bots on 404s today (Q07)                                                           |

**What runs out first:** monthly image transformations (Q06), then Worker requests per day, since every photo is a Worker request (Q06). The 10 ms CPU per uncached render is the standing risk (`docs/architecture.md` §3); Q07 removes the avoidable part of it. None of these needs new machinery now.

**Scaling moves, each deferred with its trigger:**

| Move                                                                                 | Trigger number                                                        | Finding |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------- |
| Log and count the `/img` fallback; drop one output format or the 1,920 px width      | > 250 photos in Myndasafn, or a fallback seen in Workers Logs         | Q06     |
| Workers Paid ($5/month, 10M requests, 30 s CPU)                                      | > 60k Worker requests/day for a week, or any `1102` (CPU limit) error | Q06     |
| Serve photos without invoking the Worker (R2 custom domain + transformations by URL) | Workers Paid ruled out and > 80k requests/day                         | Q06     |
| Page and project the Myndasafn list                                                  | > 1,000 media rows                                                    | Q20     |
| Split the nightly cron; page the backup                                              | `documents` JSON > ~1 MB, or a cron CPU error                         | Q21     |
| Move videos to YouTube/Vimeo links only (already supported)                          | R2 > 7 GB                                                             | —       |

## Layer map & dependency rule

Phase 5 (clean-architecture) score: **5/7 diagnostics pass → 8/10.** Business rules run with no DB or framework, the component graph has no cycles, the CMS knows nothing of any site, and `workers/app.ts` is the composition root. Two rows only partly pass, both deliberate: use cases call Drizzle directly (no repository port), and run-mode checks are spread out (Q16).

| Circle                         | Modules                                                                                                                       | Depends on                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Entities (content rules, pure) | `packages/cms/src/{fields,richtext,translate,slug,gallery,media,seo,locales,shape,labels,define}.ts`                          | Zod only                                                 |
| Use cases + persistence        | `packages/cms/src/server/{documents,read,library,overview,translate,media,video,reset}.ts`                                    | Entities, `db/schema.ts`, Drizzle, D1/R2/Images bindings |
| Interface adapters             | `packages/cms/src/server/index.ts` (Hono routes: parse, call, pick status), `server/access.ts`, `admin/api.ts` (typed client) | Use cases (server); server **types** only (admin)        |
| Frameworks / UI                | `packages/cms/src/admin/*` (React), `sites/<name>/app/*` (React Router loaders + components), `sites/<name>/workers/*`        | Adapters and entities                                    |
| Site policy (config)           | `sites/<name>/cms.config.ts`, `sites/<name>/app/{content,seasons}.ts` (config hooks), locales                                 | `@norduo/cms` entities                                   |
| Composition root               | `sites/<name>/workers/app.ts`                                                                                                 | everything                                               |

Checked: `packages/cms/src/server` never imports `admin/` or React; `admin/` imports `../server` with `import type` only (6 files); no file in `packages/cms/src` names a site in code (the hits for "projects", "equipment" and "berghald" are examples in comments); sites import only the package's public entry points (`@norduo/cms`, `/server`, `/admin`, `/seed`).

| Violation / partial boundary                                             | Location                                                                   | Fix                                                                                                     | Status                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------- |
| Use cases interleave validation and Drizzle queries (no repository port) | `packages/cms/src/server/documents.ts:255-391`                             | None now (decision below); keep pure rules (`planLocale`, `editLocale`, `schemaOf`) outside, as today   | accepted (to confirm) |
| Run mode decided in four places, with different tests                    | `server/index.ts:118`, `:136`; `server/video.ts:57`; `workers/cache.ts:44` | One `runMode(env)` helper                                                                               | open (Q16)            |
| Page-cache counter owned by the translation module                       | `server/translate.ts:224-229`                                              | Move to `server/content-version.ts` beside `contentVersion`                                             | open (Q24)            |
| Site re-implements a CMS rule (which fields hold photos)                 | `sites/berghald/app/components/Blocks.tsx:47-49`, `AboutBlocks.tsx:82-90`  | Call `mediaIdsOf` (`packages/cms/src/media.ts:103`)                                                     | open (Q12)            |
| Link safety lives in a renderer, not the field type                      | `AboutBlocks.tsx:99-102`                                                   | A `link()` field kind in `packages/cms`                                                                 | open (Q11)            |
| Workers AI and Access certs are called directly from use cases           | `server/translate.ts:91-112`; `server/access.ts:25-36`                     | Already behind seams (`Translator` type, `verifyAccessJwt`); add timeouts there (Q05), no new interface | partial: seam exists  |

## Data & storage decisions

Phase 9 (ddia-systems) score: **5/7 → 7/10.** The data model fits (self-contained documents as JSON in one SQLite table, with a reference table for the many-to-many photo uses). Partitioning and hot keys don't apply. Derived data is separated (`media_refs`, the content version and cache entries are rebuilt from documents). Failing rows: concurrency on read-then-write paths isn't guarded (Q08), and failover/restore is untested (Q04).

- **Isolation.** D1 is SQLite with one writer per database: each statement, and each `db.batch([...])`, runs as one serializable transaction. Reads made _before_ a batch are not part of it, so every "read, decide, then batch" path is open to lost updates and write skew between two requests.
- **Read-then-write paths** (none locked today; all assume one editor at a time):

  | Path                                                   | Location                                  | Anomaly                                                                                            | Recommended guard                                                    |
  | ------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
  | Save a document (any locale)                           | `server/documents.ts:255-311`, `:353-391` | Lost update: two tabs or editors, last write wins with no warning                                  | `where updated_at = :loaded` on the upsert; 409 on 0 rows (Q08)      |
  | Icelandic save rebuilds other locales                  | `server/documents.ts:303-308`             | A concurrent English edit is replaced by a rebuild from the earlier read                           | Same precondition, on every locale row the batch writes (Q08)        |
  | Slug uniqueness                                        | `server/documents.ts:154-205`             | Write skew: two drafts take the same slug                                                          | Accepted in code (`documents.ts:151-153`); revisit with a 2nd editor |
  | Media delete removes the photo from galleries          | `server/library.ts:160-190`               | Rewrites documents from a stale read; a save in between can reference the deleted photo            | Same `updated_at` precondition per document row (Q08)                |
  | Save checks that media exist, then writes `media_refs` | `server/documents.ts:297-301`, `:388`     | A photo deleted in between: the FK on `media_refs.media_id` fails the batch (500, nothing written) | Acceptable: fails safe; map to 409 if seen                           |
  | Translation writes back                                | `server/translate.ts:203-216`             | Guarded already (`updated_at` unchanged), the pattern Q08 should copy                              | —                                                                    |

- **Cross-store writes (D1 + R2) are not atomic.** Photo: R2 put, then D1 insert (`server/media.ts:139-151`); video: browser PUT, then D1 insert (`server/video.ts:130-170`); delete: D1 batch, then R2 delete (`server/library.ts:175-188`). Each failure leaves an orphan object, never a row without an object. Recommended rule: C7 plus a sweeper (Q09).
- **Replication.** D1 read replication isn't enabled. Keep it off. If it is ever turned on, use the Sessions API with a bookmark for admin reads, so editors read their own writes; the `content_version` read can tolerate lag.
- **Backups and restore.** D1 Time Travel (30 days) plus the nightly JSON export (90 days) per `docs/architecture.md` §8. Gaps: same bucket as the media, no check-in, no rehearsed restore, and no second copy of the R2 media itself (Q04). RPO today: 0 for D1 within 30 days (Time Travel); none for photos and videos. RTO: unknown until a drill is run.
- **Schema evolution.** Expand-only migrations and the content-shape guard are in place and enforced (`docs/architecture.md` §2). Gaps: no automated check that `db/schema.ts` matches `migrations/` (Q10), and hand-run content scripts leave no record (Q18).
- **Personal data.** `enquiries` (personal data) is created but unused on `main`; retention arrives with #45. It is rightly left out of the backups (`workers/backup.ts:6-9`).

## Decision log

| Date       | Decision (proposed unless noted)                                      | Rationale                                                                                                                                         |
| ---------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-06 | Keep Drizzle inside `src/server/*`; no repository interfaces          | D1 is the only store and is shared by every site; pure rules are already tested without a DB; a port adds interface with no second implementation |
| 2026-12-06 | Fix lost updates with a conditional update on `updated_at`, not locks | SQLite has no `SELECT … FOR UPDATE`; a precondition inside the existing batch is atomic and costs nothing                                         |
| 2026-12-06 | No new datastore (KV, Durable Objects, Queues) for current needs      | All load is 2–3 orders of magnitude below free-tier limits; each trigger above names when to reconsider                                           |
| 2026-12-06 | Keep the content version in D1, read on every request                 | One row read per request is cheap and keeps the cache key correct everywhere; watch that the fragment survives the Cache API (Q01)                |
| 2026-12-06 | Keep D1 read replication off                                          | Admin read-your-writes would need Sessions bookmarks; no latency need yet                                                                         |
