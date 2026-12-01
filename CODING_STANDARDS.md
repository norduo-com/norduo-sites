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

## Database

- **Migrations only add.** A migration in `packages/cms/migrations` must work with the Worker code already deployed on every site and on other PRs' previews (one preview D1). Add tables and nullable or defaulted columns; drop or rename in a later PR, after the code that read the old shape is live everywhere (`docs/architecture.md` §2).

## Spacing

- `pnpm lint` rejects arbitrary spacing values and non-token radii in sites. Numeric spacing (`mt-2`) is for small gaps inside one component where no token in `docs/spacing-system.md` fits; gaps between cards, boxes and sections use the tokens.
