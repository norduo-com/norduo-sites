#!/usr/bin/env bash
# Runs before every deploy. Uploads the build's source maps to Sentry so stack traces are
# readable, then deletes the client ones so they're never deployed.
# Debug IDs tie each file to its map, so no release name has to match.
#
# A Sentry outage must not block a deploy (#158): each upload is retried, and one that still
# fails is a warning on the CI run, not an error. Its stack traces stay unreadable until a later
# deploy uploads the maps again.
set -euo pipefail
cd "$(dirname "$0")/.."

# Upload tries per project, and the pause before the next one (grows by this much each time).
attempts="${SOURCEMAPS_ATTEMPTS:-4}"
retry_delay="${SOURCEMAPS_RETRY_DELAY:-5}"

# Client maps would be served as public assets. The Worker's stay: wrangler reads them while
# bundling and doesn't upload them (no `upload_source_maps`), so they're never public.
# On every exit, so a failure above can't leave them for a deploy that goes on anyway.
delete_client_maps() {
  find build/client -name '*.map' -delete
}
trap delete_client_maps EXIT

# upload <project> <folder>: 0 when uploaded, 1 after the last failed try.
upload() {
  local project="$1" folder="$2" try=1
  until SENTRY_PROJECT="$project" sentry sourcemap upload --no-wait "$folder"; do
    if ((try >= attempts)); then
      echo "::warning::Source maps for $project not uploaded after $attempts tries; deploying without them."
      return 1
    fi
    echo "Source map upload for $project failed (try $try of $attempts); retrying in $((try * retry_delay))s."
    sleep "$((try * retry_delay))"
    try=$((try + 1))
  done
}

if [[ -n "${SENTRY_AUTH_TOKEN:-}" ]]; then
  # A stored `sentry auth login` would otherwise win over SENTRY_AUTH_TOKEN.
  export SENTRY_FORCE_ENV_TOKEN=1
  export SENTRY_ORG=norduo-au
  # Injecting only edits local files, so a failure here is a real error and stops the deploy.
  sentry sourcemap inject build/client
  sentry sourcemap inject build/server
  # --no-wait: in CI the CLI would otherwise hold the deploy until Sentry has processed the files.
  # Both projects are tried even when the first one fails.
  upload berghald-vefstjorn build/client || true
  upload berghald-server build/server || true
else
  echo "SENTRY_AUTH_TOKEN is not set: source maps are not uploaded."
fi
