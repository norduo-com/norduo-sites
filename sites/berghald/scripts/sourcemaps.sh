#!/usr/bin/env bash
# Runs before every deploy. Uploads the build's source maps to Sentry so stack traces are
# readable, then deletes the client ones so they're never deployed.
# Debug IDs tie each file to its map, so no release name has to match.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n "${SENTRY_AUTH_TOKEN:-}" ]]; then
  # A stored `sentry auth login` would otherwise win over SENTRY_AUTH_TOKEN.
  export SENTRY_FORCE_ENV_TOKEN=1
  export SENTRY_ORG=norduo-au
  sentry sourcemap inject build/client
  sentry sourcemap inject build/server
  # --no-wait: in CI the CLI would otherwise hold the deploy until Sentry has processed the files.
  SENTRY_PROJECT=berghald-vefstjorn sentry sourcemap upload --no-wait build/client
  SENTRY_PROJECT=berghald-server sentry sourcemap upload --no-wait build/server
else
  echo "SENTRY_AUTH_TOKEN is not set: source maps are not uploaded."
fi

# Client maps would be served as public assets. The Worker's stay: wrangler reads them while
# bundling and doesn't upload them (no `upload_source_maps`), so they're never public.
find build/client -name '*.map' -delete
