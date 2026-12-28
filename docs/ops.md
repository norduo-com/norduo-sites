# Operating the live sites

Checked commands for looking at a deployed site. Run them from `sites/<name>` (wrangler reads its `wrangler.jsonc`). Names below are Berghald's; the PR preview uses `berghald-preview` and `berghald-preview-media-eu`.

## Secrets

The PR preview Worker only ever gets version uploads, never a deploy, so its secrets go on a version; new versions inherit them. `secret put` there fails with "latest version isn't deployed".

| Worker     | Command                                                 |
| ---------- | ------------------------------------------------------- |
| production | `npx wrangler secret put <NAME>`                        |
| preview    | `npx wrangler versions secret put <NAME> --env preview` |

Without `--env preview`, wrangler warns about multiple environments and saves nothing. Check with `npx wrangler secret list` (production) or `npx wrangler versions view <id> --env preview`, with the id from `npx wrangler versions list --env preview`; `versions view` sometimes hangs, so run it in the background.

Every deploy and PR preview compares these names with the secrets the site needs (`scripts/check-secrets.ts`; add a new secret to its list) and puts a warning on the CI run for each one missing, or when it can't list them. It never fails the run. By hand: `npx tsx scripts/check-secrets.ts production` (or `preview`).

**`PREVIEW_SECRET`** signs the Forskoða links (a long random string, e.g. `openssl rand -base64 32`). Set it on both Workers; without it the button answers "Ekki tókst að opna forskoðun" and no draft opens.

## PR preview

- **Dependabot PRs get no preview** ("Preview deploy" shows as skipped), so their dependency code never runs with the deploy secrets. To preview one, read the changes, then push the commits to your own branch and open a PR from it.
- **URL of a PR's preview**, from its branch (quote the URL: zsh treats `?` as a glob):
  `gh api "repos/norduo-com/norduo-sites/deployments?ref=<branch>" --jq '.[0].statuses_url' | xargs gh api --jq '.[0].environment_url'`

## CI

**One failed job's log while other jobs still run.** The job id ends its link in `gh pr checks <n>` (`…/job/<id>`):

```sh
gh api --allow-escape-sequences repos/norduo-com/norduo-sites/actions/jobs/<id>/logs > <file>
```

Then search the file for `##[error]` and `FAIL`.

## Playwright browsers

A local run that fails with `Executable doesn't exist` needs its browser: `pnpm --filter berghald exec playwright install chromium` (`webkit` for the `webkit` and `iphone` projects). All worktrees share one browser cache.

## Logs

- **Why a request failed, after the fact:** Cloudflare dashboard → Workers & Pages → `berghald` → Logs. Observability is on, so every `console.warn` is kept, e.g. `media upload refused { route, error, status }`.
- **Live, while someone reproduces it:** `npx wrangler tail berghald --format pretty`. The connection drops after a while ("Unable to reconnect"); restart it before each reproduction.

## Health check

- `GET /api/cms/health` only says the Worker runs. `GET /api/cms/health?deep=1` also runs `select 1` on D1 and an R2 `head` of a sentinel key: 200 `{ ok: true }`, or 503 `{ ok: false, failed: "d1" | "r2" }`. The answer is cached for 60 s, so a monitor can poll it freely. [Uptime monitoring](#uptime-and-alerts) polls the deep URL.

## Lock a site

Closes a site's public pages, e.g. when the subscription isn't paid. It is one row in the site's D1, takes effect on the next request and needs no deploy. Nothing in Vefstjórn changes it. The owner runs it, from `sites/<name>`:

```sh
# Lock
npx wrangler d1 execute berghald --remote --command "insert into site_meta (key, value) values ('locked', 1) on conflict (key) do update set value = 1"
# Unlock
npx wrangler d1 execute berghald --remote --command "delete from site_meta where key = 'locked'"
# Check: 503 is locked, 200 is open
curl -s -o /dev/null -w '%{http_code}\n' https://berghald.eythorkonrads.com/
```

- **Closed:** every public page, `/sitemap.xml`, `/llms.txt` and draft preview links answer 503 with `noindex` and the "temporarily closed" page (English under `/en`). The quote form takes nothing.
- **Still working:** Vefstjórn (Yfirlit shows a red banner) and its API, the health check, so the uptime monitor doesn't alert, the nightly jobs, the signed links in enquiry emails, and photo, video and share-image addresses.
- **Deploys** run as usual. The smoke test accepts the closed page and checks only the deep health URL, so **after unlocking, open the site** to see that the latest deploy's pages load.
- **If D1 can't be read**, a locked page request is served as if open (a D1 blip must never close a paying site) and logged as `site state read failed`.
- **A restore** (D1 Time Travel or a nightly backup) also brings back the lock as it was then: check it afterwards.
- **PR preview:** use `berghald-preview --env preview --remote`. Every PR preview shares that D1, so unlock when done.

## Billing

`apps/billing` is local only: nothing for it exists on Cloudflare.

**Revolut's API:** read it from the OpenAPI description in [`revolut-engineering/revolut-openapi`](https://github.com/revolut-engineering/revolut-openapi). `developer.revolut.com` answers automated requests with 403.

**Locally,** a checkout with `sites/berghald/.dev.vars` runs billing beside the site (`vite.config.ts`). Fill its database before opening Vefstjórn › Áskrift:

```sh
pnpm --filter berghald billing:seed active   # or noCard, failed1, failed3, locked, ended
```

The data is made up. The seed replaces everything, and only works on a local database. There is no Access locally, so Vefstjórn treats you as `admin@example.com`, an administrator; a request with the header `x-dev-user: editor@example.com` is an editor.

**Switching state with `pnpm dev` running.** Reseeding works while the dev server runs, without a restart: billing's local D1 is read per request, so the next load of Áskrift shows the new data. `pnpm billing:seed <state>` does it from another terminal, and Áskrift has a bar with a dropdown (Prufustaða) that does the same and reloads the screen (about 3 seconds). The bar exists only under `vite dev` in a checkout with `.dev.vars`: the route behind it is a Vite plugin (`scripts/billing-dev.ts`), and the screen renders the bar only behind `import.meta.env.DEV`, which a build replaces with `false`. So no build, PR preview or deploy has either, and the production-mode smoke test checks that. The dropdown starts on the state this dev server last seeded, or blank. A reseed through `billing:seed` is not seen by the dropdown until the next switch.

**The card page.** "Bæta við korti" in Áskrift asks billing for a 15-minute link and opens the card page, which billing serves. Locally the site serves it under `/__dev/pay` (a route that answers only in development mode, through a second binding, `BILLING_PAY`); the provider is a fake, so nothing is real and no key is needed. Try it:

```sh
pnpm --filter berghald billing:seed noCard   # or active, failed1, failed3, locked, ended
pnpm --filter berghald dev                   # then Vefstjórn › Áskrift › Bæta við korti
```

The fake card field lists its test cards under the form: `4242 4242 4242 4242` is saved (and paid), and a number ending `0002` is declined, `9995` has too little money, `0069` is expired, `3220` asks for the bank's window, `0341` is kept although the payment fails, `1000` gets no answer and `0119` loses the connection. Any expiry in the future and any three digits do. Add `&fake=slow` or `&fake=fail` to the card page's address to see the card field loading or failing to load. `GATEWAY=fake-hold` (in `vite.config.ts`) shows the text for a card check that is a small hold instead of a 0 DKK check.

Billing's public side and its private side are two entrypoints of one Worker: the default one serves only the card page (`src/pay`), and Áskrift's routes are in `Internal`, which only a service binding that names it can reach (`apps/billing/src/index.ts`). The card page's address, secret and provider are billing's `PAY_BASE_URL` (var), `LINK_SECRET` (secret) and `GATEWAY` (var); with no `LINK_SECRET` or `GATEWAY` the button and the page refuse, so nothing works by accident.

### Daily charge

At 07:00 in Copenhagen billing's Cron Trigger charges what is due (primary card, then backups), invoices every paid charge that has no invoice (the card page's too), stores each PDF in R2 (`invoices/{year}/{number}.pdf`) and sends the receipt (`apps/billing/src/job`). A payment every card refused is tried again on day 3 and day 7, with an email after each of the three tries and a final warning two days before the site locks. Cron counts in UTC, so it starts at 05:00 and 06:00 and does nothing at the one that isn't 7 there. Every step is found again from D1, so a run that stopped is finished by the next one and running it twice changes nothing.

**It is a dry run unless `DAILY_CHARGE` is `live`** (or `fake`, local only)**:** it logs what it would do and writes, charges and sends nothing. Its log lines start `daily-charge` and carry ids only; `daily-charge done` counts what happened. A run in which a step failed shows as a failed cron invocation.

| Setting              | Kind                 | What                                                                                    |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------- |
| `DAILY_CHARGE`       | var                  | `live` to charge and send; `fake` does it with the fake provider, for local runs        |
| `GATEWAY`            | var                  | `revolut` for a live run. With `revolut` the card page stays closed until #226          |
| `REVOLUT_API_URL`    | var                  | `https://merchant.revolut.com` or `https://sandbox-merchant.revolut.com`                |
| `REVOLUT_SECRET_KEY` | secret               | Merchant API secret key                                                                 |
| `SELLER`             | secret               | Who invoices are from: `{"name", "careOf"?, "address", "cvr", "email", "website"}` JSON |
| `EMAIL`              | `send_email` binding | Cloudflare Email Service. Never add `"remote": true`: local runs would send real mail   |
| `INVOICES`           | R2 binding           | The invoice PDFs                                                                        |

A live run that lacks one of these fails before charging anything. Receipts say `[PRÓFUN]` in the subject unless the provider is Revolut's production address.

**If something sticks:**

- A charge left `pending` is waiting for the provider; the [webhook](#webhook-and-reconcile) or the next run looks it up again. After two days the run fails and logs `daily-charge stuck` (counted from when a card page try began, not from when the charge was made): check the order in Revolut. No other card is tried while its payment may still go through.
- `charge.paid_twice` (in the log and in `audit_log`) means two orders took money for one charge: refund one in Revolut. `charge.amount_differs` means a paid order's amount or currency isn't the charge's: it is left unsettled, so check both.
- A charge every card refused is `failed`, and the subscription has `failed_since`. The job tries it again on day 3 and day 7 from then, and nothing is charged by itself after the third try. A retry reopens the same charge (`charges.retry` says which try it is); "Reyna greiðslu aftur" in Áskrift does the same at once and isn't one of the three; it is refused unless `DAILY_CHARGE` is on, and after 5 asks in 24 hours.
- `email outcome unknown` means an email may or may not have gone (its `emails_sent` row has neither `sent_at` nor `error`). It is never resent by itself. To send it again: `update emails_sent set error = 'resend' where key = '<key>'`; the keys are `receipt:<number>`, `payment-failed:<charge id>:<try>` and `final-warning:<charge id>`.
- A client without a card stays due and is charged one period per run once a card is saved.

**Run it locally** (nothing leaves the machine but the exchange-rate lookup; emails are written to files and listed in the log), from `apps/billing`:

```sh
npx wrangler d1 migrations apply norduo-billing --local
npx wrangler dev --var DAILY_CHARGE:fake --var 'SELLER:{"name":"Test ApS","address":"Testgade 1","cvr":"00000000","email":"hi@example.com","website":"example.com"}'
# time is in milliseconds and must be 07:00 in Copenhagen; this is 10 March 2027
curl "http://localhost:8787/cdn-cgi/handler/scheduled?time=1804658400000"
```

### Webhook and reconcile

Revolut calls `POST /webhooks/revolut` on the card page's address. The endpoint checks `Revolut-Signature` (HMAC-SHA256 over `v1.{Revolut-Request-Timestamp}.{raw body}` with `REVOLUT_WEBHOOK_SECRET`; any one of several signatures may match while a secret is rotated) and refuses a timestamp more than 5 minutes off. The event only names an order: billing looks that order up and applies what it is now, through the same code as the daily job (`src/job/reconcile.ts`), so repeated and late events change nothing. A declined payment of the job's takes the next card at once, but only while `DAILY_CHARGE` is on.

| Answer | When                                                                                    |
| ------ | --------------------------------------------------------------------------------------- |
| 204    | Done, or nothing to do                                                                  |
| 401    | Wrong signature or an old timestamp                                                     |
| 409    | Deliver again: a run or a card page try holds the charge, or the look-up failed         |
| 503    | `REVOLUT_WEBHOOK_SECRET` or the provider isn't configured: nothing is read or looked up |

Revolut delivers again three times, ten minutes apart. What is still missed, the daily job finds: it looks its own pending charges up, then every other charge pending over an hour (a payment from the card page), by the order's id and by our reference.

The webhook is registered once per environment with `POST /api/webhooks` (`url`, and `events`: `ORDER_COMPLETED`, `ORDER_PAYMENT_DECLINED`, `ORDER_PAYMENT_FAILED`, `ORDER_FAILED`, `ORDER_CANCELLED`); the answer holds the `signing_secret`. `POST /api/webhooks/{id}/rotate-signing-secret` makes a new one; give its expiration period enough time to set the new secret.

**Before billing goes live** (owner, in this order):

1. Turn on Workers Paid ([#199](https://github.com/norduo-com/norduo-sites/issues/199)).
2. Create the database: `npx wrangler d1 create norduo-billing --jurisdiction eu`, and put its id in `apps/billing/wrangler.jsonc` in place of the zeros.
3. The deploy binds both of these, so set them up first. Create the invoice bucket and lock it for six years: `npx wrangler r2 bucket create norduo-billing-invoices --jurisdiction eu`, then `npx wrangler r2 bucket lock add norduo-billing-invoices invoices invoices/ --retention-days 2192 --jurisdiction eu`, and add `"jurisdiction": "eu"` to the `INVOICES` binding. Turn on sending for `norduo.com`: `npx wrangler email sending enable norduo.com`.
4. Do steps 1–3 and 5 of the [deploy guard](#deploy-guard).
5. Deploy billing once by hand. On an up-to-date `main` with no local changes, run `pnpm --filter @norduo/billing test` (nothing else checks the migrations on this path), then from `apps/billing`: `npx wrangler d1 migrations apply norduo-billing --remote`, then `npx wrangler deploy`. **Only then** add the binding to the site, or the site's deploy fails:

   ```jsonc
   "services": [{ "binding": "BILLING", "service": "norduo-billing", "entrypoint": "Internal" }],
   ```

   Add it to the top level of `sites/<name>/wrangler.jsonc`. PR previews stay without it unless a preview billing Worker is made.

6. Make billing's CI token (deploy guard, step 4), then give CI a billing deploy: a job of its own on the protected environment that runs `pnpm --filter @norduo/billing test`, the migrations and `wrangler deploy`. Run the test in that job: the check job only tests what a push touched, so it can miss an unapproved migration from an earlier push. Don't add a `deploy` script (`src/config.test.ts` forbids one): **Deploy sites** runs every package's `deploy`.
7. Add the client and its users. Áskrift shows only to a user billing knows as an administrator.
8. For the [daily charge](#daily-charge), set the settings in its table. Leave `DAILY_CHARGE` unset until a dry run's log and a charge in Revolut's sandbox look right. Charge the sandbox from `wrangler dev` on local data (or a Worker with its own D1 and bucket): a `live` sandbox run on the real billing takes real invoice numbers and locks its PDFs for six years.
9. Once the card page has its public address, register the [webhook](#webhook-and-reconcile) at `<that address>/webhooks/revolut` and set its signing secret: `npx wrangler secret put REVOLUT_WEBHOOK_SECRET` from `apps/billing`.

### Deploy guard

The repo asks for the owner's review and checks billing's migrations. A ruleset on `main` requires the CI checks, so a failing migration check blocks the merge. It does not require code-owner review yet.

- **Review:** `.github/CODEOWNERS` asks the owner to review a PR that touches `apps/billing`. GitHub never asks a PR's own author, so a PR opened from the owner's account gets no request.
- **Migrations:** [destructive ones](#destructive-migrations) fail CI until approved.

**Owner steps** (GitHub and Cloudflare settings):

1. Have agents open PRs from their own GitHub account or App, not yours.
2. After step 1, in the `main` ruleset (Settings → Rules → Rulesets), turn on "Require a pull request before merging" with "Require review from Code Owners". Before step 1 you couldn't approve your own PRs.
3. Protect the environment billing will deploy from. `production` exists without protection, and **Deploy sites** runs in it, so a required reviewer there holds every site deploy too. To hold only billing, create `billing-production` instead. Either way: yourself as required reviewer, "Prevent self-review" off, deployment branches `main` only. Create it before a workflow names it: GitHub creates a missing environment with no protection.
4. Once `norduo-billing` exists: Cloudflare → Manage account → Account API tokens, a token with the Workers Editor role on `norduo-billing` only, plus D1 write. Save it in that environment as `CLOUDFLARE_API_TOKEN` (under another name if the environment is `production`, which holds the sites' token).
5. Narrow the tokens in `production` and `preview` so they can't deploy `norduo-billing` or write its database. `preview` matters most: any branch of this repo can use it. Berghald's custom domain may not work with a token limited to one Worker, so keep the old token until a deploy passes with the new one.

In step 4, see whether D1 write can be limited to one database. If it can't, every token that runs migrations can also write billing's data. Cloudflare's docs name no D1 permission that allows migrations but no other SQL, so a token only limits where CI writes, and the check below limits what a migration does.

### Destructive migrations

`apps/billing/src/migrations.test.ts`, part of `pnpm check` and CI, fails when a billing migration says `DROP` or `DELETE`, in any case. Comments, strings, quoted names and a foreign key's `ON DELETE no action` or `restrict` don't count. drizzle-kit writes a `DROP TABLE` when it rebuilds a table to change a column, so read the SQL. It looks for those two words only: an `UPDATE`, `REPLACE INTO` or `INSERT OR REPLACE` that loses data passes. Other ways to lose data are not checked, and neither are `packages/cms` migrations.

**To approve one** (owner only; an agent never does): read the migration, then add the approval line from the failed run to `apps/billing/approved-destructive-migrations.txt` on the PR's branch (GitHub's web editor will do). Or, from `apps/billing`: `shasum -a 256 migrations/<file>.sql >> approved-destructive-migrations.txt`. It covers that file's exact content, so any change needs a new line. Nothing stops a PR from adding the line itself until the ruleset requires code-owner review ([deploy guard](#deploy-guard), step 2).

## Super admin

`apps/super-admin` (admin.norduo.com) is local only, like billing.

```sh
pnpm --filter @norduo/super-admin dev        # or: dev many, dev empty
pnpm --filter @norduo/super-admin test:e2e   # after pnpm build
```

Both run it in front of the built billing Worker with made-up clients in an in-memory database, signed in by a throwaway Access team (`scripts/local.ts`). The app reloads as you edit; after changing billing or the app's Worker, start the command again. The e2e server takes a port of its own for each checkout, or `E2E_PORT` plus 2.

**Before it goes live** ([#226](https://github.com/norduo-com/norduo-sites/issues/226), owner, after billing's own steps above):

1. Put an Access application over admin.norduo.com that allows only Norduo.
2. Set `ACCESS_TEAM_DOMAIN` and that application's `ACCESS_AUD` as `vars` in `apps/billing/wrangler.jsonc`, and deploy billing. Without both, every admin route answers 503.
3. Give `apps/super-admin` its route and a `deploy` script, and change the test in `worker/config.test.ts` that forbids them.

## Admin screenshots

`pnpm --filter berghald screenshots:admin` pictures Vefstjórn's screens and every Áskrift state, at desktop and phone width, to compare side by side with the prototype. It builds the site and serves it as the e2e tests do (fresh local data from the fixtures, needs `.dev.vars`), writes PNGs to a new folder outside the repo and prints its path. They never go into the repo or a PR. It shares the e2e run's port and local data, so don't run both at once in one checkout. A screen or state it misses is one more test in `sites/berghald/e2e-screenshots/admin.spec.ts`.

## Uptime and alerts

Sentry watches the site and sends email to the members of the `norduo-au` org. The free (Developer) plan has **one** uptime monitor, so it is on the deep health URL and `/` isn't checked on its own.

**Uptime monitor** "Berghald deep health" (project `berghald-server`, id `2739925`): `GET https://berghald.eythorkonrads.com/api/cms/health?deep=1` every 5 minutes, 10 s timeout. Two failures in a row (no answer, or not 2xx) open an issue; one success resolves it.

| Alert                              | Emails when                                              |
| ---------------------------------- | -------------------------------------------------------- |
| `Berghald down`                    | the uptime monitor opens or reopens its issue            |
| `Worker: new issue (production)`   | the Worker reports an error not seen before              |
| `Worker: error spike (production)` | one error happens more than 10 times in an hour (hourly) |

Sentry's own "Send a notification for high priority issues" is still on too.

An enquiry email that reaches nobody is reported to Sentry too: see **Enquiry email** below.

- **See them:** `sentry api "organizations/norduo-au/detectors/2739925/"` and `sentry alert issues list norduo-au/berghald-server`.
- **At launch, move the monitor to berghald.is:** save this as `/tmp/monitor.json`, then run `sentry api -X PUT "organizations/norduo-au/detectors/2739925/" --input /tmp/monitor.json`, and update the URL above.

  ```json
  {
    "type": "uptime_domain_failure",
    "name": "Berghald deep health",
    "enabled": true,
    "dataSources": [
      {
        "url": "https://berghald.is/api/cms/health?deep=1",
        "method": "GET",
        "headers": [],
        "body": null,
        "intervalSeconds": 300,
        "timeoutMs": 10000,
        "traceSampling": false
      }
    ],
    "config": {
      "mode": 1,
      "environment": "production",
      "downtimeThreshold": 2,
      "recoveryThreshold": 1
    }
  }
  ```

## R2

The buckets are in the **EU jurisdiction**, fixed when a bucket is created. Every `wrangler r2` command on them needs `--jurisdiction eu` (the Cloudflare API: header `cf-r2-jurisdiction: eu`), and their S3 endpoint is `<account>.eu.r2.cloudflarestorage.com`. In `wrangler.jsonc`, the binding's `jurisdiction` and the `R2_JURISDICTION` var must match.

- **Create a media bucket:** `npx wrangler r2 bucket create berghald-media-eu --jurisdiction eu`
- **List objects:** wrangler has no list command. Dashboard → R2 → `berghald-media-eu` → Objects (a folder like `tmp/` is gone when empty).
- **Fetch one object:** `npx wrangler r2 object get berghald-media-eu/media/<id>.webp --jurisdiction eu --remote --file out.webp`
- **Lifecycle rules:** `npx wrangler r2 bucket lifecycle list berghald-media-eu --jurisdiction eu`. `tmp-1d` deletes `tmp/` after 1 day on both media buckets: `npx wrangler r2 bucket lifecycle add berghald-media-eu tmp-1d tmp/ --expire-days 1 --jurisdiction eu`. `backups-90d` on `berghald-media-eu` clears the copies under `backups/`, written before [backups](#backups) had their own bucket.

## Backups

The 03:00 UTC cron writes one JSON array of rows per table to `<YYYY-MM-DD>/<table>.json` in `berghald-backups`, where a lifecycle rule deletes it after 90 days. The bucket is in the EU jurisdiction, so every wrangler R2 command on it needs `--jurisdiction eu`. `enquiries` is not backed up. Photos and videos get [their own copy](#photos-and-videos). The preview Worker has no cron, so `berghald-preview-backups` stays empty.

- **Did last night run?** Sentry → Crons → `berghald-backup` (project `berghald-server`; the first run creates it). A failed or missing run opens an issue; each table that failed is reported as its own error, and the photo copy as `Media copy failed`.
- **A table's file is missing** (it failed that night): take that file from the night before.
- **Older copies**, written before this bucket, are in `berghald-media-eu` as `backups/<YYYY-MM-DD>/<table>.json` until they expire.
- **New bucket:** `npx wrangler r2 bucket create berghald-backups --jurisdiction eu`, then `npx wrangler r2 bucket lifecycle add berghald-backups expire-90d --expire-days 90 --jurisdiction eu`.

### Photos and videos

The same cron copies every file of the media library (`media/<id>.webp` and `.mp4`) that isn't there yet to `berghald-media-copy`, at most 20 a night, newest first. A big library therefore takes several nights the first time: [Logs](#logs) show `mediaCopy` with how many are still `waiting`. Enquiry photos are never copied. The bucket has **no lifecycle rule** (`npx wrangler r2 bucket create berghald-media-copy --jurisdiction eu` is all it needs), and its size counts toward R2's free 10 GB like the originals.

- **Restore a file** that is gone from the media bucket while its row is still in D1 (for a video: `.mp4` and `video/mp4`):

  ```sh
  npx wrangler r2 object get berghald-media-copy/media/<id>.webp --jurisdiction eu --remote --file /tmp/restore.webp
  npx wrangler r2 object put berghald-media-eu/media/<id>.webp --jurisdiction eu --remote --file /tmp/restore.webp --content-type image/webp
  ```

- **Restore every file** (the media bucket was lost, D1 is fine):

  ```sh
  npx wrangler d1 execute berghald --remote --json --command "select key, mime from media" | jq -r '.[0].results[] | "\(.key) \(.mime)"' > /tmp/media.txt
  while read -r key mime; do
    npx wrangler r2 object get "berghald-media-copy/$key" --jurisdiction eu --remote --file /tmp/restore.bin < /dev/null &&
      npx wrangler r2 object put "berghald-media-eu/$key" --jurisdiction eu --remote --file /tmp/restore.bin --content-type "$mime" < /dev/null ||
      echo "NOT restored: $key"
  done < /tmp/media.txt
  ```

- **A file that is in neither bucket** can't be restored, and its row fails `berghald-backup` every night, hiding other failures. Delete that item in Vefstjórn (add it again if someone still has the original).

- **Deleted by mistake in Vefstjórn:** the row and the file go at once, so only the copy is left, if a night has passed since the upload. Find the id by filename in an earlier night's `media.json`, download the file with the `get` command above and add it in Vefstjórn again.
- **Erase a file for good** (someone asks for it): deleting it in Vefstjórn leaves the copy, so also run `npx wrangler r2 object delete berghald-media-copy/media/<id>.webp --jurisdiction eu --remote` (`.mp4` for a video; its poster is a photo of its own).

### Restore the live site

Within 30 days, D1 Time Travel is simpler: `npx wrangler d1 time-travel restore berghald --timestamp <ISO time>`. For anything older, do steps 1 and 3 of the drill below, then:

1. Note the way back: `npx wrangler d1 time-travel info berghald`
2. `npx wrangler d1 execute berghald --remote --file /tmp/restore/restore.sql`
3. Check the counts: `npx wrangler d1 execute berghald --remote --command "select type, count(*) from documents group by type"`

It replaces all content with that night's. Enquiries are left as they are, and so are the rows of photos and videos added since. If the database itself was lost, those rows are gone and the 03:00 cleanup deletes any file without one: remove the cron trigger (dashboard → the Worker → Settings) until you have saved what you need.

### Restore drill

Restores a night's backup into the preview D1. Run from `sites/berghald`. The files are live content: keep them out of the repo and delete them afterwards. Every PR preview shares this D1, and until step 6 it holds the live settings, so **don't send a test enquiry**: it would go to the client.

1. Download one night:

   ```sh
   mkdir /tmp/restore
   for t in documents media media_refs site_meta; do
     npx wrangler r2 object get berghald-backups/<YYYY-MM-DD>/$t.json --jurisdiction eu --remote --file /tmp/restore/$t.json
   done
   ```

2. Note the bookmark to return to: `npx wrangler d1 time-travel info berghald-preview --env preview`
3. Turn the files into SQL: `npx tsx scripts/restore-sql.ts /tmp/restore > /tmp/restore/restore.sql`
4. Run it: `npx wrangler d1 execute berghald-preview --env preview --remote --file /tmp/restore/restore.sql`
5. Check: `npx wrangler d1 execute berghald-preview --env preview --remote --command "select type, count(*) from documents group by type"` matches the files, and a PR preview shows the live texts. Photos are missing there, because the files hold only their rows.
6. Put the preview back: `npx wrangler d1 time-travel restore berghald-preview --env preview --bookmark <bookmark>`
7. `rm -r /tmp/restore`, and add a line below.

| Date | Backup from | Into | Result |
| ---- | ----------- | ---- | ------ |

Not yet run against Cloudflare: the first backup in `berghald-backups` is written the night after this is deployed. The steps from the cron to the restored rows have been checked locally.

## Video upload setup

Videos are PUT from the browser straight to R2 with a presigned URL, so each bucket needs a CORS rule and each Worker an S3 token for its bucket. Done once per site.

1. **CORS rule** (an agent can do this): write `cors.json` in wrangler's format, then `npx wrangler r2 bucket cors set berghald-media-eu --file cors.json --jurisdiction eu` and check with `npx wrangler r2 bucket cors list berghald-media-eu --jurisdiction eu`.

   ```json
   {
     "rules": [
       {
         "allowed": {
           "origins": ["https://berghald.eythorkonrads.com", "https://berghald.is"],
           "methods": ["PUT"],
           "headers": ["content-type"]
         },
         "maxAgeSeconds": 3600
       }
     ]
   }
   ```

   On `berghald-preview-media-eu`, use `"origins": ["*"]`: every PR has its own origin, and the presigned URL is what allows a PUT.

2. **S3 token** (the user, in the dashboard: wrangler can't make it, and the secret shows once): R2 → API → Manage API tokens → Create Account API token: _Object Read & Write_, applied to that one bucket only. Then set `R2_ACCOUNT_ID` (the account ID on the R2 page), `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` with the commands in [Secrets](#secrets). The preview Worker gets its own token for `berghald-preview-media-eu`. The bucket name and jurisdiction are `R2_BUCKET` and `R2_JURISDICTION` in `wrangler.jsonc`.

Without these, adding a video fails with `501 noVideoUpload` (logged as `media upload refused`), and a PUT refused by CORS shows as `PUT network`.

## Cloudflare MCP

The Cloudflare MCP (`mcp__plugin_cloudflare_cloudflare__execute`, when the session has it) acts on the account through the API: D1 SQL (`POST /accounts/{id}/d1/database/{db}/query`), R2 objects, Access apps and policies, Worker secrets and settings. Check live config and data with it before handing the check to the user; writes to live resources need the user's go-ahead.

## D1

- **Query:** `npx wrangler d1 execute berghald --remote --command "select id, width, height from media order by created_at desc limit 5"`
- **Migrations:** `pnpm --filter berghald db:migrate:remote`. Deploys run it too.

### Content scripts

One-off rewrites of stored content live in `sites/berghald/scripts/content/*.sql` (named `<date>-<topic>.sql`, idempotent, run by hand before the deploy that needs them; the command is in each file's header). They are not tracked by D1, so **add a line here whenever one runs**, with the D1 and the date, and never run one without checking the log first.

| Script                           | `berghald` (prod)                                                           | `berghald-preview`                                              |
| -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `2026-11-30-content-model.sql`   | not recorded (before this log)                                              | not recorded (before this log)                                  |
| `2026-11-30-service-seasons.sql` | not recorded (before this log)                                              | not recorded (before this log)                                  |
| `2026-12-15-work-period.sql`     | 2026-12-26, 0 rows changed (no old period or year), after #235 was deployed | not run, not needed: no old rows (checked read-only 2026-12-26) |

All are safe to run again if unsure; record the run when you do. `2026-12-15-work-period.sql` (#189) must run on a D1 right after the Worker with Verktími as a month-year range is deployed to it; until then the project pages leave the period out, and saving a project in Vefstjórn drops its old year (and asks for the period again), so don't save projects in between.

## Roll back

A bad deploy is two things: the Worker code and, since a deploy applies D1 migrations first, the schema. Undo them separately.

- **Worker:** `npx wrangler rollback` (from `sites/<name>`) redeploys the previous version; `npx wrangler deployments list` shows the history, and `npx wrangler rollback <version-id>` picks an older one. Secrets and bindings stay as they are. Roll back, then fix forward on `main`; the next deploy replaces it. The PR preview never needs this: push again.
- **Schema:** don't undo migrations. They only add (expand, then contract; `docs/architecture.md` §2), so the previous Worker runs fine against the new schema and a Worker rollback is safe at any time. A migration that drops or renames is only allowed once no deployed code reads the old shape, so it is the one thing a rollback can't cover.
- **Content scripts** (above) rewrite stored data and are not undone by a rollback. If the old Worker can't read what a script wrote, undo it by hand with a reverse `UPDATE`, or restore D1: Time Travel within 30 days (`npx wrangler d1 time-travel restore berghald --timestamp <ISO time>`, see [Backups](#backups) for older copies). Time Travel restores the whole database, so edits saved by editors and enquiries received since that time are lost; prefer the reverse `UPDATE` when it is only a few documents.

## Seeding

`pnpm --filter berghald seed [--source <dir>] [--target local|prod] [--no-translate]` loads a seed folder through the admin API (format: `packages/cms/src/seed/folder.ts`). Without `--source` it loads the committed fixtures (`sites/berghald/seed/fixtures`); the real content lives in a private folder outside the repo.

- **Local:** start `pnpm --filter berghald dev` first. The seed wipes all documents, photos and videos (`POST /admin/reset`, development only) and loads the folder; run it as often as needed.
- **Prod, once:** `pnpm --filter berghald seed:prod --source <private dir>`. It reads the service token from `.env.access` (see **Behind Access**) and refuses if any document exists. English is machine translated on each save; a quota error leaves texts pending for the nightly retry. `SEED_API` overrides the target URL (e.g. `https://berghald.is/api/cms` after launch).
- **Already seeded?** This only reads. It answers with a count per collection (one row per document and language) and for media, each with its newest time in UTC; an empty database gives just `(media)` 0. Run it from `sites/<name>` (`--local` for the dev database). It groups by `type` rather than joining a `union all` per collection, because D1 limits the terms in a compound SELECT.

  ```sh
  npx wrangler d1 execute berghald --remote --command "select type, count(*) as rows, datetime(max(updated_at) / 1000, 'unixepoch') as newest from documents group by type union all select '(media)', count(*), datetime(max(created_at) / 1000, 'unixepoch') from media"
  ```

- The folder is checked against `cms.config.ts` before anything is written. Photos are made into masters with Sharp (≤ 2560 px, EXIF dropped), so HEIC isn't supported: convert it first.

## Enquiry email

The quote form saves to D1 (`enquiries`), then emails every address in Stillingar → "Senda fyrirspurnir á", one message each, with Worker `send_email` (binding `EMAIL`). The emails go out after the visitor has the answer (`waitUntil`), and each send is given up after 10 s. When none goes out the row gets `email_status = 'failed'` and the nightly job retries it for 14 days.

- **From:** `ENQUIRY_FROM` in `wrangler.jsonc` (prod and preview). Send from a subdomain (`mail.<domain>`), set up in the dashboard before the first send: Compute → Email Service → **Email Sending** → Onboard Domain, and pick the subdomain; its DNS records go under that subdomain only. **Not Email Routing:** onboarding a domain there writes MX records on the root domain, which breaks a mailbox hosted elsewhere.
- **Recipients** must each be a verified destination address (Email → Email Routing → Destination addresses; account-level, 200 per account). An unverified one (`E_RECIPIENT_*`) is skipped and logged; the others still get the mail. Say so when the client adds an address.
- **Turnstile:** create a widget (Turnstile → Add widget, Managed) for the site's hostnames, preview Worker included. Put the site key in `TURNSTILE_SITE_KEY` (`wrangler.jsonc`, public) and the secret with `wrangler secret put TURNSTILE_SECRET` (also `--env preview`). Production uses the real widget's key; preview uses Cloudflare's test key (`1x00000000000000000000BB`), which needs the matching test secret. The key and secret must come from the same widget: with a missing or mismatched secret the Worker refuses every enquiry outside development.
- **Failed sends are reported:** when no recipient gets the email, the Worker reports `Enquiry email failed (<code>)` (or `Enquiry email not sent (<code>)` when D1 stopped it) to Sentry, from the visitor's request and from the nightly retry alike. The code is `E_RECIPIENT_*`, `E_SEND_TIMEOUT`, `no-recipients`, `not-configured` or an error's name; nothing from the enquiry is in the report or the logs. It arrives through `Worker: new issue (production)`. Sentry usually files later failures under the same issue, so look there instead of waiting for another email (the spike alert needs more than 10 in an hour). A send that timed out may still arrive, and the nightly retry then sends it a second time. List the rows with `select id, created_at from enquiries where email_status = 'failed'`.
- **Turnstile outage:** if siteverify doesn't answer within 5 s, answers with an HTTP error or reports `internal-error`, the enquiry is accepted with `unverified = 1`, the email says so ("Óstaðfest") and Workers Logs show `Enquiry accepted unverified`. A rejected token is always refused. Spam can get through while it lasts. If the widget itself can't load, the visitor gets no token and the form says so.
- **Photos and links:** set `wrangler secret put ENQUIRY_SECRET` (a long random string; also `--env preview`). It signs upload tokens and the links in the email. Without it enquiries still save and send, but photos and the links are dropped (logged). Changing it breaks every link already sent. Photos live in R2 under `enquiries/<id>/` of the media bucket; no lifecycle rule covers them, the nightly job deletes them.
- **Retention:** the 03:00 UTC cron deletes enquiries after 12 months (4 years from "Merkja sem verk"), sends those whose browser stopped before finishing and retries failed emails. The preview Worker has no cron.
- **Delete an enquiry on request (GDPR Art. 17):** find its id, then call the admin route, which deletes the photos and the row:

  ```sh
  npx wrangler d1 execute berghald --remote --command "select id, created_at from enquiries where email = '<address>'"
  scripts/access.sh -X DELETE https://berghald.is/api/cms/admin/enquiries/<id>
  ```

  The client's own mailbox copies are the client's. Time Travel keeps D1 for 30 days.

- **Locally:** `.dev.vars` has an empty `TURNSTILE_SITE_KEY`: the form skips the widget, the Worker skips the check (only while `ENVIRONMENT=development`), and the email is printed in the Worker's log instead of sent.
- **Test it:** send an enquiry on the PR preview or the live site, then `npx wrangler d1 execute berghald --remote --command "select id, email_status, locale from enquiries order by created_at desc limit 3"`. Never copy an enquiry's contents into an issue or PR.

## Photos

- **Check a photo's EXIF:** download `/img/1920/<id>` and run `exiftool <file>`; it lists no GPS, Make or Model.
- **Widths:** `/img/<480|960|1440|1920>/<id>`; any other width is 404.

## Behind Access

The PR previews (the whole Worker) and the live site's `/vefstjorn` and `/api/cms/admin` are behind Cloudflare Access. An agent gets through with a service token kept in `.env.access` at the root of the main checkout (git-ignored by `.env.*`); the session-start hook links it into each worktree. Check a PR preview yourself with it before handing the check to the user. Without the file, ask the user to check the page.

`scripts/access.sh` is `curl -s` with the token's headers:

```sh
scripts/access.sh https://pr-<n>-berghald-preview.kh-krimper.workers.dev/ | grep -oE '<title>[^<]*</title>'
scripts/access.sh "https://pr-<n>-berghald-preview.kh-krimper.workers.dev/api/cms/admin/content/pages/home?locale=en"
```

The token opens the preview app and the live admin app ("Berghald Vefstjórn", policy "agent token"). A 302 to `cloudflareaccess.com` means the token isn't allowed on that Access app. The token can save content, like an editor: on the live site, read only, unless the user asked for the write.

**Setup (once, by the user):** Zero Trust → Access → Service credentials → Service Tokens → create `agent-preview`. Then, on each Access app it should open, add a policy with action **Service Auth** and the rule **Service Token = agent-preview**. Put the Client ID and Secret in `.env.access` as `CF_ACCESS_CLIENT_ID=` and `CF_ACCESS_CLIENT_SECRET=`. The Worker accepts the token's JWT as it is (`packages/cms/src/server/access.ts` needs no email).

## Sentry

- **Check the Worker reports errors:** open `/api/cms/admin/debug/error` while logged in through Access. It throws on purpose; the event shows up in Sentry tagged with the environment (`production` or `preview`).
- **Check Vefstjórn reports errors:** on any `/vefstjorn` screen, run `setTimeout(() => { throw new Error('Vefstjórn test') })` in the browser console. (An error thrown straight in the console isn't reported.)
- **Projects:** `berghald-server` (Worker) and `berghald-vefstjorn` (browser) in the `norduo-au` org, EU region, IP storage off.
- **DSNs:** `SENTRY_DSN` (Worker project) and `SENTRY_ADMIN_DSN` (Vefstjórn project), set with the commands in [Secrets](#secrets).
- **A run warns "Source maps for … not uploaded":** Sentry was down, or refused the token, on every try (4 by default, `SOURCEMAPS_ATTEMPTS`), and the deploy went on without the maps. The site is fine; stack traces from that version stay minified. The next deploy uploads maps for its own build. If it keeps happening with Sentry up, check `SENTRY_AUTH_TOKEN`.
- **Read issues and events** (agents: the `sentry` CLI, signed in once by the user). `statsPeriod` takes only `24h` or `14d`:

  ```sh
  sentry api "projects/norduo-au/berghald-server/issues/?query=is:unresolved%20environment:production&statsPeriod=24h"
  sentry api "organizations/norduo-au/issues/<id>/events/?full=true"   # privacy check: user, request headers/data/query/cookies
  sentry api -X PUT "organizations/norduo-au/issues/<id>/" -F status=resolved
  ```

- **Live admin without the Access token:** the agent token opens only the PR preview. Drive the user's own browser session with Claude in Chrome, or ask the user.

## Reviewer permissions

Orchestrator's code reviewer is Claude Code in `default` permission mode, run in the worker's worktree, with nobody to answer a prompt: a call that would prompt is refused.

**Where they are set**

- `.claude/settings.json`: allow rules, for reads only.
- `.claude/hooks/allow-review-post.mjs`: a `PreToolUse` hook for the reviewer's two writes (posting a `COMMENT` review, and `ao review submit` with the text on stdin), in reviewer sessions only (`AO_REVIEW_SESSION_ID`). It matches the whole command, which a rule's `*` can't, so a new write goes here. Only the two forms in the reviewer's task match (a quoted heredoc, or its `printf` fallback), with the POST's JSON on one line in the heredoc.
- Orchestrator allows a few reads of its own when it starts the reviewer.

Each worktree uses its own copy, so a branch gets a change once it has it from `main`.

**Reading a refusal**

- `ao review ls <session>` shows `failed (turn_ended_without_submit)`.
- The reviewer's transcript is the `.jsonl` file that names the run id, in the worker worktree's folder under `~/.claude/projects/`.
- A refused call's result has `toolDenialKind` and `permissionDecision.reasonCode`: `bashMiss:no-rule-match` (nothing allows it) or `bashMiss:too-complex` (no rule can judge it, as with some heredocs). On an accepted call, `permissionDecision.source` is `hook` when the hook allowed it.

**Testing a change**

1. `pnpm --filter @norduo/config test`: the table of allowed and not-allowed commands.
2. Against the real permission check, from the worktree root, with a prompt file asking for one command and saying it is a permission test:

   ```sh
   AO_REVIEW_SESSION_ID=test GH_TOKEN=invalid claude -p --permission-mode default --setting-sources=project --output-format json < prompt.txt
   ```

   Use a made-up PR number, session and run id, so that nothing is written. Run it again without `AO_REVIEW_SESSION_ID`: the command must be listed in `permission_denials`. An empty list counts only if the model made the call. For this control run, use a plain-words body: Claude Code refuses some heredocs on their text alone.

**A change is done when a real reviewer run posts its review on the PR and submits its verdict** (`ao review ls` shows the run completed). The tests above don't run Orchestrator's reviewer.
