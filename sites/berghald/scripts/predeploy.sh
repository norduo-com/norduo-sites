#!/bin/sh
# Runs first in `deploy` and `deploy:preview`. Refuses to deploy a working copy or a build that
# carries development mode (ENVIRONMENT=development), which turns off the Access check and the
# page cache. `vite build` copies .dev.vars into build/server, so both are checked.
# Exits 1 and says what to remove. Also warns, without failing, about a Turnstile test site key in a
# production build. Run from anywhere.
dir=$(dirname "$0")/..
fail=0

if [ -e "$dir/.dev.vars" ]; then
  echo "predeploy: sites/berghald/.dev.vars exists. Never deploy from a checkout that has it: rm sites/berghald/.dev.vars, then rebuild."
  fail=1
fi

# The build's copy (quoted or not): a stale build can hold one even when .dev.vars is gone.
built="$dir/build/server/.dev.vars"
if [ -f "$built" ] && grep -Eq "^ENVIRONMENT=['\"]?development" "$built"; then
  echo "predeploy: the build has ENVIRONMENT=development in build/server/.dev.vars. Remove .dev.vars and rebuild."
  fail=1
fi

config="$dir/build/server/wrangler.json"
if [ -f "$config" ] && grep -Eq '"ENVIRONMENT" *: *"development"' "$config"; then
  echo "predeploy: the built Worker config sets ENVIRONMENT=development. Check wrangler.jsonc and rebuild."
  fail=1
fi

# Cloudflare's test keys pass or block every visitor. PR previews use one on purpose.
if [ -f "$config" ] && ! grep -Eq '"targetEnvironment" *: *"preview"' "$config" &&
  grep -Eq '"TURNSTILE_SITE_KEY" *: *"[123]x0{20}[A-F]{2}"' "$config"; then
  echo "predeploy: WARNING: production has a Turnstile test site key. Put the widget's site key in wrangler.jsonc."
fi

exit $fail
