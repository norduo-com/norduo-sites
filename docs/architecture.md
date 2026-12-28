# Architecture & tech stack

Decided 17 Nov 2026 for the first site, Berghald.is. v1 = MVP: the public site is built as designed, and only the admin (Vefstjórn) is cut back.

## 1. Repo structure – one monorepo

The CMS (Vefstjórn) is a shared package so future client sites can reuse it. Each site lives in its own folder and deploys on its own, with its own data.

```
/
├─ apps/
│  ├─ billing/      # Norduo's billing Worker: its own D1, reached only by service binding
│  └─ super-admin/  # admin.norduo.com: a static app in front of billing's admin routes
├─ packages/
│  ├─ cms/          # Vefstjórn: admin UI (React), Hono API routes, generic D1 schema (Drizzle)
│  ├─ ui/           # shared components, Tailwind preset, spacing tokens
│  └─ config/       # shared ESLint, TS configs
├─ sites/
│  └─ berghald/     # public site, cms.config.ts, block components, wrangler.jsonc
├─ .github/workflows/
├─ turbo.json
└─ pnpm-workspace.yaml
```

- To add a new site: create `sites/<name>`, reuse `packages/cms`, and give it its own Worker, D1 and R2.
- Sites never share data.

## 2. Multi-site CMS design

The CMS knows nothing about any site's pages or elements. Each site describes its content in a config, and Vefstjórn builds its screens from that config.

**Three layers**

1. **`packages/cms` (generic):**
   - admin shell, login, list and edit screens, Myndasafn (media library)
   - photo upload to R2, saving to D1, Hono routes
   - field types: text, rich text, toggle, image, gallery, select, multi-select, relation (one or many), slug, month-year range, year, URL, email, phone, group, repeater, blocks
   - rich text is stored as a small JSON tree (paragraphs, headings, lists; bold, italic, links and the site's own marks), not HTML, so the Worker never sanitizes markup; `richTextToHtml` escapes it on output
   - a `slug()` is made from its `from` field while a draft and locked on first publish; the server owns it and editors can't type it
2. **Site config (`sites/<name>/cms.config.ts`):** the site's
   - collections (e.g. Verkefni, Þjónusta), each with `drafts`, `sortable` and `layout`: `split` (the list beside the selected item's editor, the default) or `table` (a table, each item on its own edit page at `<collection>/<slug>`, a new one at `<collection>/_new`)
   - singletons (e.g. settings); `showUnder: 'pages'` lists one under Síður og textar instead of the menu (the footer)
   - pages: a fixed set, each with its `route` and its path in every other locale (`localeRoutes: { en: '/services' }`), its own header fields, `seo()` and the block types it allows from the site-wide `blocks` library. The header and SEO are fixed fields, not blocks. Pages are stored as type `pages` with the page name as the slug, so a page can share its name with a collection.
   - the `blocks` library (e.g. intro, services carousel, quote form)
   - **config hooks**, all optional and generic: data and pure functions that Vefstjórn runs, never site React components. Every string they return is a key in the site's `cms` namespace, so the config still holds no wording.
     - `list.notice(now)`: a banner above a collection's list (Berghald: which season it is, on Þjónusta)
     - `list.badge(doc)`: tags on each row (Berghald: a service's seasons)
     - `warnings(docs)`: collection-wide warnings on the list and in the editor; they never block a save (Berghald: more than four published projects on the home page)
     - `note: true` on a collection, singleton or page: a side card with a lock icon, its text at `<owner>.note` (Berghald: what Norduo manages, on Stillingar; the cookie table, on Vafrakökur)
     - `admin.shortcuts: [{ name, to }]`: links on Yfirlit, labelled `admin.shortcuts.<name>`
3. **Site components:** each site renders its own blocks. The CMS stores _what_ a block contains, and the site decides _how_ it looks.

**Pages = a fixed header + SEO, then an ordered list of blocks.** In the page's editor, editors add blocks from the page's allowed types, remove them and move them up or down; nothing is stored until the page is saved. Blocks that list a collection or read settings store only their own text (eyebrow, heading, lead, button); their items come from the collection. A new site with different pages or elements defines its own blocks, and the CMS needs no changes.

**A site draws every page's blocks through one registry** (Berghald: `app/components/blocks/registry.tsx`). It has an entry per block type with `load` (the stored fields to what the browser gets) and `render`, plus `needs` when the block lists a collection (services, projects, team, equipment). TypeScript fails until every type in `cms.config.ts` has an entry. A page's loader calls `loadBlocks(db, page.blocks, { locale })` (`app/blocks.server.ts`), which reads only what the page's blocks need, their photos (found through their `image()` fields) and links in the page's locale, then draws them with `<Blocks>`. So a block works on any page the config allows it on, and adding a block type is one registry entry plus its component. A page only decides where its own slots go (Þjónustulisti, Verkefnalisti) and how its container looks; on the privacy and cookie pages, running text (`prose`) sits in the text column and other blocks follow below at full width.

**Storage:**

- A generic D1 schema shared by all sites: a `documents` table with `type`, `slug`, `locale`, `status` (draft/published), `data` (JSON) and timestamps, a `media` table and an `enquiries` table.
- Every site uses the same migrations. Each site's deploy applies them, then deploys its Worker, so for a while the old Worker runs against the new schema, and a site whose deploy failed keeps its old code. Every PR preview also shares one preview D1. So **migrations only add** (expand, then contract): add a table or a nullable/defaulted column first; drop or rename only in a later release, once no deployed code reads the old shape.
  - Between those releases `schema.ts` is ahead of the migrations: put the exact SQL `db:generate` still wants in `PENDING_CONTRACT` (`packages/cms/src/db/migrations.test.ts`). The later PR commits that migration and empties the list.
  - While the list is not empty, put the old column back in `schema.ts` before running `db:generate` for another change and remove it again afterwards, or that migration takes the drop with it.
- Zod schemas generated from the config validate data on save and give the frontend typed content.
- **The config only adds.** Site loaders trust stored JSON (no parse on read, to save CPU), so a field is never removed, retyped or made required in place. `contentShape()` lists every stored path and kind; each site commits it (`sites/<name>/content-shape.json`) and a unit test fails `pnpm check` on a removal or retype. After adding fields: `UPDATE_CONTENT_SHAPE=1 pnpm --filter <site> test`. To remove or retype one, first rewrite the stored content with a one-off script, then record with `CONTENT_SHAPE_BREAKING=1` too.
- Trade-off: JSON is harder to query than real tables. That's fine at this scale (about 10 projects).

**Drafts:** collections with `drafts: true` save as draft or published. Pages and singletons go live on save. Only published content is rendered publicly.

**Draft preview** (`server/preview.ts`): a collection with `preview: (doc) => path` in `cms.config.ts` gets a Forskoða button in Vefstjórn. It saves the item as Drög (never publishes), asks `POST /admin/content/:type/:slug/preview` for a token and opens the public path with `?forskodun=<token>`. The token is `<expiry>.<HMAC-SHA256(type, slug, expiry)>` signed with the `PREVIEW_SECRET` secret, valid for 1 h and for that one document; without the secret nothing is signed or accepted. The loader passes the grant from `grantPreview` to `listPublished({ preview })`, which then also reads that slug's draft; every other list stays published-only. A bad or expired token ends the loader with a 403. Any request with `forskodun` skips the edge cache both ways and is sent `cache-control: private, no-store` and `x-robots-tag: noindex` (`workers/cache.ts`). Icelandic only until English URLs land (#12). Berghald: Verkefni only; Þjónusta has no page of its own to preview.

**SEO:** `seo()` holds a keyword, title (60), description (160) and an optional share image. An empty title or description falls back to the owner's `titleFrom` / `descriptionFrom` field (rich text as plain text, cut at 160). The keyword is shown only in Vefstjórn's Google preview, never output as a meta tag. `seoMeta()` resolves the fallbacks for the site's `<head>`.

**Share images:** a site passes `createCmsApi` a `shareImage` hook: a `spec` (which collections, what the picture shows, a layout `version`; shared with the loaders) and a `render` that draws it. After a save, once translation is done, each published locale gets `share/<type>/<slug>.<locale>.<hash>.jpg` in R2 unless that key exists (the hash covers title, cover and layout version, so the URL is immutable). Berghald draws the cover darkened with the title in Outfit 700 through the Images binding (`workers/share.ts`); lines are wrapped and aligned with a glyph table built from the font (`pnpm --filter berghald share:glyphs`, checked by a test). The font is served from `public/fonts` and fetched by URL, so it is out of reach where the whole Worker is behind Access (PR previews). Images are also made when a related item changes (renaming a service re-makes its projects') and by the nightly translation retry. Deleting or unpublishing a service does not re-make them. `/share/*` serves hits as immutable and 404s misses. A project page links the made image, else the cover. `wrangler dev` can't draw text, so local dev and e2e make no image. The input is the cover master for now; if its bytes push the call over 10 ms CPU, use a ~1200 px derivative (`coverInput`).

**Per-site admin branding:** the config sets Vefstjórn's logo, title, menu order and menu icons; labels come from the site's `cms` namespace. Layout and shapes are the CMS's (`packages/cms/src/admin/theme.css`), neutral unless the site sets the `--color-vs-*` variables; the font is the site's. See `packages/cms/DESIGN.md`.

## 3. Rendering & publishing

- The public site is **rendered by the Worker on request** (React Router framework mode, SSR) and **cached at the edge**.
- The cache key includes a content version in D1 (`site_meta.content_version`), which goes up on every save or delete in Vefstjórn, drafts included. Any change makes pages re-render on their next visit, in every data centre. No rebuild or purge list is needed. The key also includes the deployed Worker version (`CF_VERSION_METADATA`), since a deploy replaces the hashed `/assets` files a cached page links to, and Berghald's current season, since the home page lists services in season first and that changes without a save.
- Only the edge keeps pages. Every response from it, cache hit or not, is sent `cache-control: private, no-cache`, so a browser asks again before showing a page and never shows one whose `/assets` files a deploy has removed (#150). For a few seconds after a deploy a request can still reach the previous version; `scripts/smoke.sh` retries the whole page for that reason.
- Each deploy also ships the previous build's `/assets` files, so a page that is already open, or one the previous version serves during those seconds, still finds them (#154). `scripts/keep-previous-assets.ts` downloads them from the live site, using the file list each build publishes at `/asset-manifest.json`. They last one deploy. It doesn't cover the reverse: a new page whose file request reaches the previous version.
- The key keeps only the query params React Router reads (`_routes`, `index`, `paths`, `version`), sorted; others (`utm_*`, `fbclid`, a random `?x=`) are dropped and the page is rendered from that clean URL, so they can't force uncached renders. Every request, hits included, reads `content_version` from D1 (one small read, well inside the free tier's daily reads).
- Watch out: the Workers free plan allows 10 ms CPU per request. Because of the cache, most visits never render, but if uncached renders go over that limit, the fix is Workers Paid at $5/month (30 s CPU).
- **Site lock** (#176, `packages/cms/src/server/lock.ts`): a `locked` row in `site_meta`, written only by hand (`docs/ops.md`, Lock a site) until billing (#18) does. Every page request reads it in the same query as `content_version`, before the cache is looked at; a locked answer (503, `noindex`, `no-store`, `x-site-locked`) is never stored, so lock and unlock take effect at once. Each site draws its own closed page (Berghald: `app/components/LockedPage.tsx`, plain HTML without React Router). Vefstjórn, its API, health and the cron stay open; the CMS refuses the public enquiry writes.
- The Vefstjórn UI is served from the same Worker at `/vefstjorn`.

## 4. Hosting – Cloudflare, no paid server

| Part            | Where                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public site     | Worker SSR + edge cache, refreshed on publish                                                                                                                                                                                                                                                          |
| Vefstjórn UI    | `berghald.is/vefstjorn`, same Worker                                                                                                                                                                                                                                                                   |
| API             | Same Worker, running **Hono** at `/api/cms`                                                                                                                                                                                                                                                            |
| Content         | **D1** (SQLite), accessed with **Drizzle ORM** + migrations                                                                                                                                                                                                                                            |
| Photos          | Master images (WebP, ≤ 2560 px, no metadata) in **R2**; originals are not kept (see `packages/cms/docs/adr/0001-master-image-only.md`). **Image Transformations** produce sizes and formats on request (WebP/AVIF), with a small fixed set of widths to stay under 5,000 unique transformations/month. |
| Translation     | **Workers AI** (Gemma 4 26B), run after each save; see §6                                                                                                                                                                                                                                              |
| Admin login     | **Cloudflare Access** in front of `/vefstjorn` and `/api/cms/admin`                                                                                                                                                                                                                                    |
| Quote form spam | **Cloudflare Turnstile**                                                                                                                                                                                                                                                                               |
| Quote form      | Saved to D1 (`enquiries`) **and** emailed to the client via Worker `send_email`; photos in R2 under `enquiries/<id>/` (§5). Resend free tier only if customer confirmation emails are needed.                                                                                                          |
| Domain          | berghald.is via ISNIC, DNS on Cloudflare                                                                                                                                                                                                                                                               |

Expected cost: 0 kr on Cloudflare free tiers (100k Worker requests/day, D1 5 GB, R2 10 GB, 5,000 unique image transformations/month, a daily Workers AI allowance). The only fixed cost is the .is domain.

**Billing is the exception: it runs on Workers Paid** (needed to send email, [#194](https://github.com/norduo-com/norduo-sites/issues/194)). Sites stay on the free tier.

- One Worker (`apps/billing`) serves every client, with its own D1 `norduo-billing`. It has no route, `workers.dev` address or preview URL yet: a site's Worker reaches it through the `BILLING` service binding, which names the `Internal` entrypoint. The default entrypoint is billing's one public face, the card page (`pay.norduo.com`, [#202](https://github.com/norduo-com/norduo-sites/issues/202)), and has none of Áskrift's routes.
- **Card page:** "Bæta við korti" asks billing for a link signed with `LINK_SECRET` (15 minutes, one row in `card_links`, used up by the save that stores a card, never by a declined try). The page talks to the payment provider only through `CardGateway` (`src/gateway.ts`): the fake one stands in until #226. The card, its consent (time, card, terms version, hash of the text, user, IP) and, when the new primary card is to pay what is owed, that payment are written in one batch. A card number never reaches billing.
- It is the only place client, payment and user-role data lives, so it works everything out: amounts, dunning dates and who is an administrator. The CMS passes on the address Cloudflare Access signed in and shows the answer (`packages/cms/src/subscription.ts` is the contract). Editors don't get Áskrift.
- **Daily charge** (`src/job`, a Cron Trigger at 07:00 in Copenhagen): opens a charge for each due subscription (its id is the client and period, so a period is charged once), collects it, invoices it and sends the receipt. Each phase finds its work in D1, so a run that stops is finished by the next. The provider takes no idempotency key, so the order id and each payment are stored before the provider is asked and the order is looked up before another payment. Invoice numbers are taken in the same batch that writes the invoice, so there are no gaps. It is a dry run unless `DAILY_CHARGE` is `live` (`docs/ops.md`, Daily charge).
- Opening Vefstjórn tells billing the user was seen (`client_users.last_seen_at`).
- The super admin (`apps/super-admin`) serves a static app and passes `/api/*` to billing's `Admin` entrypoint. Billing checks the Cloudflare Access token on every one of those requests itself, so a binding alone reads nothing: site Workers bind to billing too. The default entrypoint has no admin routes. Read only so far.
- Money is integers in øre. `invoices`, `consents` and `audit_log` are append-only: `src/db/append.ts` is their one writer and only inserts.
- **Nothing of it is deployed yet**, so no site's `wrangler.jsonc` has the binding and no live or preview site shows Áskrift. Local dev and e2e add it (`vite.config.ts`). Turning it on: `docs/ops.md`, Billing.

## 5. Images & uploads

- **Photo upload** (`packages/cms/src/admin/upload.ts`, `src/server/media.ts`), one file at a time, retried on a 503:
  - The browser decodes the photo, shrinks it to a master (≤ 2560 px) and re-encodes it as WebP q 0.9, or JPEG q 0.92 where it can't encode WebP; the Worker then converts that JPEG to WebP. The Worker refuses a master over 2560 px and strips any EXIF/XMP block (Safari writes one into canvas JPEGs) before storing it.
  - A HEIC the browser can't decode (≤ 20 MB) goes to `tmp/<id>` as it is; a second request makes its master (drawn onto a blank base, which drops EXIF) and deletes `tmp/<id>`. An R2 lifecycle rule deletes anything under `tmp/` after 1 day. Larger ones are refused.
  - The blurred preview (32 px WebP) and the master's width and height are stored in `media` at upload. `media_refs` (document, locale → photo) is rewritten on every save.
  - `/img/<480|960|1440|1920>/<id>` serves the widths from the master through the Images binding, AVIF ≤ 1200 px, else WebP or JPEG by `Accept`, cached with the Cache API. Other widths are 404.
- **Local dev and tests:** the local Images binding is Sharp. It can't read HEIC, ignores `draw`, `blur` and `quality`, and strips EXIF by itself, so a local EXIF check proves little; the HEIC path is only testable on the PR preview. Miniflare's Node proxy (`packages/cms/src/test/d1.ts`) can't pass a transformer into `draw()`, so the test harness drops it. Safari can't encode WebP, so the JPEG path runs only in the WebKit e2e projects.
- **Quote-form photos** (`src/enquiry-photos.ts`, `src/server/enquiries.ts`, #45): the visitor's browser shrinks each photo to a JPEG ≤ 2048 px, removes EXIF/GPS (the canvas drops it; `stripMetadata` removes the block Safari writes) and makes a ≤ 400 px thumbnail. A HEIC the browser can't decode goes up as it is (≤ 8 MB, so its GPS stays; no thumbnail). Up to 10 photos, each original ≤ 20 MB.
  - `POST /enquiries` saves the enquiry and, when photos follow, returns an HMAC upload token per photo and a finish token (1 hour). The browser PUTs each photo (`/enquiries/:id/photos/:n/full|thumb?t=`); the Worker checks the token, declared length, type and magic bytes and streams the body into R2 with no parsing. Then `POST /enquiries/:id/finish` sends the email. The key comes from the token's enquiry and photo number, never from the request.
  - The email holds each thumbnail linking to the photo through a signed link (`/enquiries/:id/photos/:n/full?sig=`; no expiry, ends when the enquiry is deleted; `no-store`, `noindex`, `nosniff`, a sandboxing CSP; the type is the one the Worker stored). Signed with the `ENQUIRY_SECRET` secret; without it enquiries still save and send, but photos and links are dropped.
  - **Merkja sem verk:** a signed link to a confirmation page; its button (a POST, so a mail scanner opening links can't mark it) sets `job_at` once.
  - **Retention** (the nightly cron, `runEnquiryJobs`): deletes an unmarked enquiry after 12 months and a job 4 years after marking (photos first, then the row); sends the email of an enquiry still `pending` after 2 hours (the browser stopped; whatever arrived); retries `failed` ones for 14 days. At most 6 deletions and 4 emails per night, for the free plan's 50 D1 queries per invocation. `DELETE /admin/enquiries/:id` (behind Access) deletes one on request (GDPR Art. 17), see `docs/ops.md`.
- **Galleries** (`gallery()`, `packages/cms/src/gallery.ts`) hold photos, MP4 videos and YouTube/Vimeo links in order. One photo, or a video with its own poster photo, is the cover; without one, the first photo is. At upload the browser takes a still from about 1 s into the video and stores it as the poster (an ordinary photo upload); where it can't decode the video (e.g. HEVC in some Chrome builds), the editor picks one.
- **Video upload** (`src/server/video.ts`, `uploadVideo` in `src/admin/upload.ts`): MP4 only, ≤ 200 MB, no count limit; longer videos go on YouTube or Vimeo. The admin API signs a presigned PUT (`aws4fetch`, 15 min) for exactly the declared size and `video/mp4`, so R2 refuses any other body with 403 and no size check is needed afterwards. The browser PUTs the file straight to `media/<id>.mp4` in one request (no multipart); a failed PUT gets one more try with a new URL. The Worker then HEADs the object and adds the `media` row. The bucket needs a PUT CORS rule and the Worker an S3 token (`docs/ops.md`). Without the token, local dev and tests PUT to the Worker instead, with the same checks; production refuses.
- `/video/<id>.mp4` streams the MP4 from R2 as it is, with byte ranges for seeking.
- **Formats:** JPG, PNG, HEIC and WebP. Only the master image is kept (ADR 0001); web versions are generated from it.
- **Alt text:** optional, but can be added on any image. Editing it in Myndasafn updates it everywhere the image is used.
- **Myndasafn (media library):** all images in one place, with filters (by where they're used, unused, without alt text), search, upload, and "Velja úr myndasafni" (pick from library) in the project editor.
  - The rules come from field types, not site names. An image used in an `image()` field anywhere (blocks and `seo()` included) can't be deleted until it's replaced there; the API refuses with 409.
  - An image used only in `gallery()` fields is removed from them, in every locale, after a confirmation (`DELETE /admin/media/:id?galleries=remove`).
  - The usage filters read `media_refs`. Only a delete reads the documents it names, to tell `image()` uses from gallery uses.
  - Search and multi-upload are in; "Velja úr myndasafni" isn't built yet.

## 6. Languages

- **react-i18next**: Icelandic first, English machine translated on save. Content translations are stored in D1, per locale.
- **Editing other locales:** the Íslenska / Enska switch in each Vefstjórn editor (§6); the site has no `/en` routes until #32.
- **Namespaces:**
  - `vefstjorn`: Vefstjórn's own generic strings, in `packages/cms/src/admin/locales/<lng>/vefstjorn.json`. Sites can't override them in v1. Language names are here as `locales.<code>`: a site adding a language adds its Icelandic name (a unit test checks it), since Chrome's `Intl` has no Icelandic.
  - `cms`: the site's content-model labels (collections, fields, blocks, choices, help), in `sites/<name>/locales/<lng>/cms.json`. `cms.config.ts` holds no labels; keys follow config paths (`collections.equipment.label`, `collections.equipment.fields.name.label` → site-wide `fields.name.label`).
  - `site`: the public site's fixed strings, in `sites/<name>/locales/<lng>/site.json`, `is` and `en`, written by hand.
  - The admin loads `vefstjorn` + `cms`, Icelandic only in v1.
- JSON is bundled statically and i18next starts synchronously, also on SSR. A missing key renders as the raw key and never crashes; a unit test fails `pnpm check` on a missing `is` label and on `site` key sets that differ between `is` and `en`.
- **Files vs D1:** text an editor would plausibly reword lives in D1 (page headers, block text, nav labels, settings). Microcopy tied to code lives in files (form labels and errors, buttons, aria labels, the language switch, the cookie banner, season and month names).
- **English content = machine translation on save, typed over by hand if wanted; nothing is approved** (`packages/cms/src/translate.ts`, `src/server/translate.ts`; the model test is on issue #31):
  - Saving the Icelandic version writes it to D1 first. Every other locale's row is then rebuilt from it: the same structure and untranslated values (photos, phone, links), with each translatable text (`i18n: true`, also inside groups, repeaters, blocks and `seo()`) replaced by its translation. A text with no translation yet keeps the Icelandic, so the public English page falls back field by field.
  - The row's `translations` column holds, per text (keyed by its path, e.g. `seo.title`, `blocks.0.data.heading`), a hash of its Icelandic source and its state: `machine`, `reviewed` (written by hand), `pending` or `failed`. Only texts whose source changed are translated again, a hand-written one included; a text that only moved (a reordered block) keeps its translation. The `needs_review` column is unused since approval was removed (#251): it is out of `schema.ts` but not yet dropped from the databases (#269).
  - After the response (`waitUntil`), the pending texts of a save go to Workers AI in **one** call as a JSON array: `@cf/google/gemma-4-26b-a4b-it` with thinking off, about 10 neurons for 12 strings. `@cf/qwen/qwen3.8-27b` is the fallback for segments Gemma gets wrong or when it is busy (`3040`). The site's `translation` config (a line about the site and a glossary) goes into the system prompt.
  - Rich text is sent one block or list item per segment, with formatting as numbered placeholders (`[1]…[/1]`), so links and marks never go to the model. A reply whose segment count or placeholders don't match is not used; if the fallback fails as well, the text is marked `failed` and keeps the Icelandic.
  - When the daily allowance runs out (`3036`), texts stay `pending`. The nightly cron (03:00 UTC, after the 00:00 reset) retries them (`retryTranslations`).
  - In Vefstjórn, each editor has an Íslenska / Enska switch. The English tab shows only the translatable texts; one says "Bíður þýðingar" or "Þýðing tókst ekki" when it is `pending` or `failed`, and otherwise nothing. Clearing an English text has it translated again. English can't be saved before the Icelandic, and Drög/Birt follow the Icelandic version.
  - Local dev and e2e have no AI binding (`remoteBindings: false`); `TRANSLATOR=fake` in `.dev.vars` writes `[en] <Icelandic>` instead. The real model runs on the PR preview and the live site.
  - The site loaders (`listPublished`, `getPage`, `getSingleton`, `pageHeaders`) also lay each locale's row over the Icelandic one field by field (`withFallback`), so an English text left empty, or an item with no English row, shows the Icelandic.
- **URLs:** Icelandic at the root (`/verkefni`), English under `/en` (`/en/projects`). Each page's path per locale is fixed in `cms.config.ts`; document slugs are shared, so the language switch (`switchLocalePath`) swaps the prefix and page segment, keeps the slug and the query, and is a plain link. `<html lang>` comes from the path. No redirect by `Accept-Language` or cookie.
- **Filters live in the path, not the query:** the edge cache key drops unknown query params, so a server-rendered filter can't use one. The project list filtered by a service is `/verkefni/thjonusta/<service slug>` (the same segment in English: `/en/projects/thjonusta/<slug>`), and a project is `/verkefni/<slug>`.
- **SEO:** each page has a self canonical and `hreflang` `is`, `en` and `x-default` (Icelandic). `/sitemap.xml` lists both with `xhtml:link` alternates, including the project list filtered by a service. Every host except `berghald.is` sends `X-Robots-Tag: noindex` (the pre-launch host, PR previews, localhost, `/llms.txt` too).
- **Agents and crawlers** (#170), all in the site, none in `packages/cms`:
  - Every page has a title and description of its own: the editor's, else the header's title and lead, else the `seo.*` texts in the `site` namespace (`app/page-meta.ts`). A filtered project list has its own too.
  - JSON-LD (`app/structured-data.ts`, pure builders) is added to each loader's `head`: the company (`HomeAndConstructionBusiness`: name, phone, email, `serviceArea`, `openingHours` and social links from Stillingar) on the home page, the services on Þjónusta, the project list and each project, and a breadcrumb trail on every page but the home page. Nodes of other pages point at the company's `@id`, the home page of their own language (`<origin>/#business`, `<origin>/en#business`), so each language's node is complete in itself. `prune` leaves out empty fields and text that is `[…]` from end to end (the seed's placeholders), so a field left unfilled never appears. Address, contact name, team and reviewers are never output.
  - `/llms.txt` (`app/routes/llms.ts`, `app/llms.ts`, https://llmstxt.org) is built from the same content: a summary, then per language (Icelandic first) the services, projects, every public page and how to get a quote (the form, else phone and email). Its fixed words are the `llms.*` keys of the `site` texts. It goes through the page cache like the sitemap.
  - `public/robots.txt` names the AI crawlers and assistants in the same group as `*`, so each keeps the `Disallow` lines for `/vefstjorn` and `/api/` (a crawler obeys only its most specific group). `workers/robots.test.ts` checks every group repeats them.
  - Server HTML has the main content without JavaScript: the scroll reveals, the intro's word-by-word light-up and the carousel's scrolling are added after hydration (`PageMotion.tsx`); `e2e/agents.spec.ts` checks the raw HTML.

## 7. Frontend stack

- **React + TypeScript**, built with **Vite**
- **React Router** (framework mode): routing and SSR on the Worker
- **Tailwind CSS**: spacing tokens from `docs/spacing-system.md`, in `packages/ui/src/tokens.css`; Berghald's colours, type, sections and motion in `sites/berghald/DESIGN.md`
- **React Hook Form + Zod**: quote form and Vefstjórn forms. The Zod schemas are shared with the API.
- **TanStack Query**: Vefstjórn data fetching, using Hono's typed RPC client
- **3D hero: plain three.js** (decided in #10; no React Three Fiber, drei or glTF pipeline)
  - The scene is procedural and imperative (`app/hero-scene/hero-scene.ts`, ported from the prototype: no models or image files): `mount(canvas, opts)` returns `dispose` and `setActive`, and observes the canvas size itself. Framing presets (`framingFor`: ≤760, ≤1100, wider) set `shift`, `zoom` and `start`; the phone number on the truck is an option. One client-only component, `HeroScene.tsx`, wraps it in `useEffect`.
  - The server renders the **hero poster** in the canvas spot; it is the LCP. It is the scene's **first frame** (time `start`, the same moment the live canvas draws first), one WebP per framing (`public/hero/poster-{ls,sm,md,lg}.webp`, a `<picture>`), drawn centred with the framing's zoom but no shift; `app.css` (`.hero-poster-img`) scales and shifts it to match the live camera at any box size, so the canvas takes over without a jump. `e2e/home.spec.ts` compares the poster with the first frame at four sizes, regenerated by `pnpm --filter berghald hero:posters` (`scripts/render-hero-posters.mjs`, see its header) whenever the scene changes. They are procedural, so they are committed. After hydration, at idle (`requestIdleCallback`), the scene is loaded with a dynamic import and its canvas fades in over the poster after the first frame. It pauses out of view or in a hidden tab, and is disposed on route change.
  - **Poster only, three never downloaded:** `prefers-reduced-motion`, Save-Data or 2g/slow-2g (`app/hero-scene/poster-only.ts`), no WebGL, or `mount` throwing.
  - Lighter on small screens (≤1100 px): DPR capped at 1.5 and a 1024 shadow map (2048 and DPR 2 above that). No runtime FPS detection.
  - Scrolling zooms and drifts the canvas with Motion (`Hero.tsx`), off under reduced motion.
  - **Budget:** the `hero-scene-*.js` chunk, with three inlined, may be at most 150 KB gzip. `pnpm --filter berghald build` runs `scripts/check-hero-size.mjs` and fails over budget, so CI's build job enforces it. Keep three imported only from `hero-scene.ts` and keep that file's name, or the check can't find the chunk.
- **Motion**: scroll and UI animations (`motion/react`)
- **Lenis**: smooth scrolling, site-wide, off under reduced motion

## 8. Environments, secrets & backups

- **Environments:** local development (`wrangler`/Vite dev with local D1/R2), PR previews and production. No staging.
- **PR previews:** every PR from this repo uploads a version of a separate `berghald-preview` Worker (wrangler env `preview`) with its own D1 (`berghald-preview`) and R2 (`berghald-preview-media-eu`; media buckets are in the EU jurisdiction), so a PR never touches live content. It is served only at `pr-<n>-berghald-preview.<subdomain>.workers.dev`, behind Cloudflare Access (the whole preview, not just the admin), and linked from the PR as the `preview` deployment. The preview D1 starts empty and is migrated on each upload. Fork PRs get no preview.
- **Seed content** (`packages/cms/src/seed`, issue #37): a generic Node runner loads a folder (one JSON file per collection, singleton and page, shaped like `cms.config.ts`, plus `media/`) through the admin API, so validation, `media_refs`, previews and translation are the same as for typed-in content. Photos get the browser's master step with Sharp. English in the folder is saved as written by hand; the rest is machine translated (`?translate=0` defers it). Local runs wipe first (`POST /admin/reset`, development only); a prod run refuses once any document exists. e2e seeds the committed fixtures (`sites/<name>/seed/fixtures`, invented text and generated images) in Playwright's `globalSetup`; the real content stays in a private folder. Commands: `docs/ops.md`.
- **Secrets:** GitHub Actions secrets for CI/deploy (Cloudflare API token and account ID, in the `production` environment), and `wrangler secret` for runtime secrets (Sentry DSN, Turnstile secret, etc.). Nothing secret is committed; this is a public repo.
- **Backups:**
  - D1 Time Travel gives 30 days of point-in-time restore.
  - A nightly Cron Trigger also exports D1 to a bucket of its own (`berghald-backups`, EU jurisdiction), one object per table (`YYYY-MM-DD/<table>.json`), kept 90 days by its lifecycle rule. Each table is written on its own, and a Sentry cron monitor alerts when a night fails or doesn't run. `enquiries` is left out: customers' personal data follows its own retention (§5), and Time Travel covers it for 30 days. Restore steps: `docs/ops.md`.
  - The same run copies new photos and videos to `berghald-media-copy` (EU jurisdiction), a limited number a night to stay within the free plan. It takes the files with a `media` row, so never enquiry photos. The copy has no lifecycle rule and nothing is deleted from it automatically.

## 9. Quality & tooling

- **pnpm workspaces + Turborepo**
- **Wrangler**: local dev and deploys
- **ESLint + Prettier**:
  - typescript-eslint strict type-checked
  - React Hooks rules
  - jsx-a11y
  - import sorting
  - prettier-plugin-tailwindcss
- **Husky + lint-staged**: lint and format on commit
- **Tests**:
  - **Playwright** for end-to-end tests
  - **Vitest** (+ Testing Library) for unit and component tests

## 10. CI – GitHub Actions

- On a PR, Turborepo's `--affected` means only the changed parts get linted, tested and built. A push to `main` runs every package, since it deploys every site; unchanged ones replay from the Turborepo cache.
- Changes to `*.md` files only run the Prettier check: lint, typecheck, test, build, e2e, preview and deploy are skipped.
- The pnpm store and the Turborepo cache are cached between runs. The e2e job runs in the Playwright image (`mcr.microsoft.com/playwright`), which already has Chromium, WebKit and their system libraries; its tag must match `@playwright/test`, and a CI step fails if it doesn't. `.dev.vars` is a build input, so the e2e build (which bundles it) never shares a cache entry with a deploy build.
- A change in `sites/berghald` runs only Berghald's tests.
- A change in `packages/cms` (or `ui`/`config`) runs the CMS tests and the tests of every site that depends on it.
- Deploys go per site via Wrangler on push to `main` (`turbo run deploy`, every site, not only the affected ones).

## 11. Monitoring & analytics

- **Sentry (free tier)**, with the focus on Vefstjórn:
  - React SDK in the admin UI only, loaded after hydration, so the public site never ships it
  - Cloudflare SDK around the whole Worker: Hono's `onError`, React Router's `handleError` and the nightly backup
  - No personal data: Sentry 11's `dataCollection` turns off user info, cookies, bodies, query strings and all but three headers, and `beforeSend` strips them again (`app/sentry.ts`)
  - One Sentry project per platform: the Worker's DSN is the `SENTRY_DSN` secret, Vefstjórn's `SENTRY_ADMIN_DSN`. Without them Sentry is off (local dev, e2e). `SENTRY_ENVIRONMENT` tags production vs preview, and the Worker version id is the release
  - No tracing: on Workers Free every span costs CPU from the 10 ms budget
  - Source maps: every build makes them; before each deploy `scripts/sourcemaps.sh` injects debug IDs, uploads them to both projects (`SENTRY_AUTH_TOKEN`, a GitHub secret in `production` and `preview`) and deletes every client `.map`, so none is ever served (#158). A failed upload is retried, and if it still fails the deploy goes on with a warning on the run, so a Sentry outage doesn't block deploys
- **Uptime check** on berghald.is
- **Google Analytics**, since ads may run later:
  - Wired through the cookie bar with **Google Consent Mode v2**, which is required for ads in the EU/EEA
  - Nothing fires before consent
  - Client-only (`app/consent.ts`, `CookieConsent.tsx`): the choice is the `berghald_samthykki` cookie (`all` or `necessary`, 12 months), read in the browser after hydration, never in a loader, so SSR and the edge cache are the same for everyone. The gtag script is only injected after statistics are accepted; withdrawing denies `analytics_storage` and deletes the `_ga` cookies. Ad signals stay denied (no marketing category yet)
  - The measurement ID is the public var `GA_MEASUREMENT_ID` in `wrangler.jsonc`; unset, no analytics loads
- **SEO**: sitemap.xml, meta/OG tags per page, Icelandic `lang` + hreflang for English

## 12. v1 admin scope (Berghald)

- **In:**
  - Yfirlit, Verkefni, Myndasafn, Þjónusta, Teymi, Tæki, Síður og textar, Stillingar
  - Áskrift: a generic screen, turned on per site (issue #18)
  - Drafts
  - English machine translation on save
  - Enquiries saved to D1, with no inbox screen yet
- **Out:** GA on Yfirlit, SEO overview/score, tutorial videos, users screen/invites, Google/Apple login, admin language switch, a separate reviews screen (reviews are edited in the Umsagnir block), enquiries inbox.

## 13. Known gaps in the scaffold

- Closed: the admin API verifies the Cloudflare Access JWT (`cf-access-jwt-assertion`): RS256 signature against the team's certs, AUD tag, issuer and expiry (`packages/cms/src/server/access.ts`). The team domain and AUD are `vars` in `wrangler.jsonc`. A missing setting fails closed (401), and only `ENVIRONMENT=development` turns the check off: a missing or misspelled value keeps it on.
- Closed: the CMS API has no public routes. Site loaders read D1 with `getPage` and `listPublished`, which pick the fields to send; a public `/content/:type` route returned whole documents, settings and SEO keywords included. The public writes are the quote form (#44, #45): `POST /enquiries`, per-photo PUTs and the finish call. Turnstile, signed tokens, size limits and the site's own check of the answers stand in front of D1, R2 and the mailbox. While siteverify itself is down, an enquiry is accepted and marked `unverified` instead of refused (#162); a rejected token is always refused. The notification email goes out after the response (#163), and one that reaches nobody is reported through the error hook (#164). It is mounted only when the site passes `enquiries` hooks to `createCmsApi`.
- Closed: `wrangler.jsonc` has the real D1 id, `workers_dev` and preview URLs are off, and the Worker is served only on its custom domain, behind Access for `/vefstjorn` and `/api/cms/admin`.
- `ENVIRONMENT=development` in `.dev.vars` turns the Access check and the page cache off. `vite build` copies `.dev.vars` into the build, so never deploy from a working copy that has one; CI deploys from a clean checkout. Two guards back this up: `runMode(env, url)` (`packages/cms/src/server/run-mode.ts`) is the only code that reads `ENVIRONMENT`, and anything but exactly `development`, or `development` on a host other than `localhost`, `127.0.0.1` or `[::1]`, is production; and `deploy` / `deploy:preview` start with `scripts/predeploy.sh`, which fails when `.dev.vars` exists or the build carries `ENVIRONMENT=development`. Because of the host check, dev reached by a LAN address (a phone) runs as production: Access answers 401.
- The Vefstjórn UI has a generic split list/editor and a table with edit pages for collections, and a form for singletons. Every field type has an input; a page's blocks and a repeater's items are added, removed and moved in its editor. The other screens and field editors from the prototype (Berghald.is — prufuvefur) still need porting.
