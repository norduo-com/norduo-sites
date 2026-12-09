#!/bin/sh
# Runs first in `deploy` and `deploy:preview`. Refuses to deploy a working copy or a build that
# carries development mode (ENVIRONMENT=development), which turns off the Access check and the
# page cache. `vite build` copies .dev.vars into build/server, so both are checked.
# Exits 1 and says what to remove. Run from anywhere.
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

exit $fail
