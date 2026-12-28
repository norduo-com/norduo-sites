# Coding standards

Read during review. These are judgement calls; anything mechanical is a lint rule or a test instead. The rules in `CLAUDE.md` (generic CMS, labels, Icelandic wording, free tier) apply too.

## Browsers

- **Every browser path has a test in an engine that takes it.** Code that branches on what the browser can do (canvas encoders, image decoders, file pickers) is covered in Chromium _and_ WebKit (`desktop`/`mobile` and `webkit`/`iphone` in `sites/*/playwright.config.ts`). Safari can't encode WebP, so photo upload takes the JPEG path only there.
- **Video in the browser is checked on a real iPhone.** Playwright's `iphone` project is desktop WebKit with a small screen; it doesn't copy iOS Safari's media rules (no frames until a video has played, no play outside the DOM). A PR that decodes, seeks or draws video lists an iPhone check on the PR preview in its test plan.
- **Server checks accept what real browsers send.** A check on client-made data (size, format, metadata) is tested with data a real browser produced, not only with fixtures from Sharp or Node. Safari writes EXIF into every canvas JPEG.

## End-to-end tests

- **Find form fields by role and exact name.** Use `getByRole('textbox', { name: 'Heiti', exact: true })`. A required field's label renders as "Heiti \*", so `getByLabel('Heiti', { exact: true })` never matches and times out.
- **A test that reads site-wide state runs in one project.** Tests run in parallel against one local D1, so a test that reads Yfirlit's latest edits or counts skips the others with `test.skip(({ isMobile }) => isMobile, '<why>')`. Playwright needs a destructured first argument, and lint refuses an empty `{}`.

## Local vs production

- **Local bindings are not production.** The local Images binding is Sharp: it can't read HEIC, ignores `draw`, `blur` and `quality`, and strips EXIF by itself (see `docs/architecture.md` §5). A test that passes only because local mode drops something says so, and the real check is listed for the PR preview.
- **Production checks are tested below the route.** With `ENVIRONMENT=production` the Access middleware answers 401 before any route runs, so a production-only branch (e.g. `501 noVideoUpload`) is tested by calling the handler's function directly, not through `app.request`.
- **CPU per request is counted.** Images binding calls cost about 7 ms CPU per MB of input on Workers Free. A request that makes several heavy calls is split, or retried on 503 from the client.

## Failures

- **A refused write carries a code the server logs.** When the Worker refuses a save, upload or delete for a reason of its own (too big, undecodable, in use), Vefstjórn shows a short Icelandic message plus the server's code, and the Worker logs the same reason (`console.warn`), so Workers Logs explain a bug report without a live `wrangler tail`. A failed read, where D1 or the network is down, shows `errors.loadFailed` with no code.
- **Outbound calls have a timeout.** Every `fetch` or binding call that can hang (Turnstile, email, translation, Access keys, Images) carries `AbortSignal.timeout(...)`, and a failure maps to a named reason that is logged and handled, not an unhandled rejection. (#117 brought the existing calls in line.)
- **A `catch` is never silent.** `catch {}` needs a `console.warn` with a short code (see above), unless a comment says why the failure is expected.
- **State changed before an outside call has a way back.** A row marked pending or locked before a call to another service must recover when the call never finishes, for instance because the Worker is killed. A `catch` around the call doesn't cover that.

## Admin forms

- **A response never overwrites input made after its request was sent.** Writing back after an `await` merges with the current form state, and is tested with a held response (as in `sites/berghald/e2e/typing-during-save.spec.ts`).

## Run mode

- **One helper decides the run mode.** Development or production comes from `runMode` in `packages/cms/src/server/run-mode.ts`; nothing else compares `ENVIRONMENT`. Development mode is refused outside local dev (#116).

## Request paths

- **A check on a request path matches the way the router does**, through `matchesRoute` (`packages/cms/src/server/route-match.ts`), with a test that it does.

## Derived state

- **A status derived from several flags is tested for each pair that can occur together**, not only one at a time.

## Content and links

- **Link values are validated by their field type.** A value that becomes an `href` is checked by its field type in `packages/cms`, not by each renderer. Target convention; #118 delivers it.
- **A new block type is config, labels and one registry entry.** Photo ids come from `mediaIdsOf(cms.blocks[type].fields, data)`, never hand-listed per block, so a block with an `image()` can't silently render no photo. Target convention; the registry `{ type → load, render }` is #124 (Q12).

## Storage

- **Cross-store writes have a fixed order.** Create in R2 first, then the D1 row. Delete the D1 row first, then R2. A failure between the two leaves an orphan, never a row pointing at nothing, and the media sweeper (#123) owns the orphans.

## CI

- **Third-party GitHub Actions are pinned to a commit SHA**, with the version in a trailing comment. Dependabot keeps them current (#133).

## Public repo

- **PR, issue and review text says what the new code does.** An old flaw's mechanics go to the orchestrator privately. What that text may hold, and how to check it before posting, is in [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md).

## Debt

- **No `TODO` or `FIXME` in code.** Anything left to do is a GitHub issue, and the code does not point to it. If the code needs to say why something is missing or inert, write that as a plain comment.
- **Broken windows get fixed in the same PR if it takes under 30 minutes.** Otherwise open an issue (no `TODO`).
- **Structure and behaviour changes never share a commit.** A refactor, rename or move is its own commit, so a behaviour change is easy to see and to revert.

## Database

- **Migrations only add.** A migration in `packages/cms/migrations` must work with the Worker code already deployed on every site and on other PRs' previews (one preview D1). Add tables and nullable or defaulted columns; drop or rename in a later PR, after the code that read the old shape is live everywhere (`docs/architecture.md` §2).
- **A billing migration is read for rows it rewrites** (`UPDATE`, `REPLACE INTO`, `INSERT OR REPLACE` in `apps/billing/migrations`), not only for what it drops or deletes: no check sees them.
- **A unique index added to a table with rows changes its writes.** The insert is an upsert or handles the conflict.
- **A write that depends on state read earlier repeats that state in its `where`**, in the same statement or batch, so two requests cannot both apply it.

## Spacing

- `pnpm lint` rejects arbitrary spacing values and non-token radii in sites. Numeric spacing (`mt-2`) is for small gaps inside one component where no token in `docs/spacing-system.md` fits; gaps between cards, boxes and sections use the tokens.
