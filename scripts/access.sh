#!/bin/sh
# curl through Cloudflare Access with the agent's service token (.env.access at the repo root).
set -a
. "$(dirname "$0")/../.env.access"
set +a
exec curl -s -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" "$@"
