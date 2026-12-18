#!/bin/sh
# Pre-commit: refuses to commit a private string (a client's name, address, ID number and the like).
# The list is kept outside this public repo, one string per line, at $NORDUO_PRIVATE_STRINGS or the
# default below. Without the file (CI, other machines) this does nothing.
# Looks at the names of added files and the lines a commit adds, ignoring case.
list=${NORDUO_PRIVATE_STRINGS:-$HOME/repos/norduo-content/norduo/private-strings.txt}
[ -e "$list" ] || exit 0

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT

# A blank line would match everything, so drop them, with stray spaces and CRs.
sed 's/^[[:space:]]*//; s/[[:space:]]*$//; /^$/d' "$list" >"$tmp/patterns" || exit 1
[ -s "$tmp/patterns" ] || exit 0

git -c core.quotePath=false diff --cached --name-only --diff-filter=ACR >"$tmp/names" || exit 1
git -c core.quotePath=false diff --cached --no-color --no-ext-diff --no-textconv --no-prefix \
  --unified=0 --diff-filter=ACMR >"$tmp/diff" || exit 1

# One "file:line:text" per added line.
LC_ALL=C awk '
  /^diff --git / { hunk = 0; next }
  !hunk && /^\+\+\+ / { file = substr($0, 5); sub(/\t$/, "", file); next }
  /^@@ / { split($3, range, ","); line = substr(range[1], 2) + 0; hunk = 1; next }
  hunk && /^\+/ { print file ":" line ":" substr($0, 2); line++ }
' "$tmp/diff" >"$tmp/added" || exit 1

# grep exits 1 for no match; anything higher means the check did not run.
grep -a -i -F -f "$tmp/patterns" "$tmp/names" >"$tmp/name-hits"
[ $? -le 1 ] || exit 1
grep -a -i -F -f "$tmp/patterns" "$tmp/added" >"$tmp/line-hits"
[ $? -le 1 ] || exit 1

[ -s "$tmp/name-hits" ] || [ -s "$tmp/line-hits" ] || exit 0

# Say where, never what.
echo "Commit stopped: a string listed in $list is in:" >&2
cat "$tmp/name-hits" >&2
cut -d: -f1,2 "$tmp/line-hits" >&2
echo "This repo is public. Use an invented value instead." >&2
exit 1
