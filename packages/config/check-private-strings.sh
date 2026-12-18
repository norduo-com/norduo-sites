#!/bin/sh
# Pre-commit: refuses to commit a private string (a client's name, address, ID number and the like).
# The list is kept outside this public repo, one string per line, at $NORDUO_PRIVATE_STRINGS or the
# default below. Without the file (CI, other machines) this does nothing.
# Looks at the names of added files and the lines a commit adds, ignoring case.
list=${NORDUO_PRIVATE_STRINGS:-$HOME/repos/norduo-content/norduo/private-strings.txt}
[ -e "$list" ] || exit 0

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT

# A blank line would match everything, so drop them, with stray spaces, CRs and a byte-order mark.
bom=$(printf '\357\273\277')
LC_ALL=C sed -e "1s/^$bom//" -e 's/^[[:space:]]*//; s/[[:space:]]*$//; /^$/d' "$list" \
  >"$tmp/patterns" || exit 1
[ -s "$tmp/patterns" ] || exit 0

git -c core.quotePath=false diff --cached --name-only --diff-filter=ACR >"$tmp/names" || exit 1
git -c core.quotePath=false diff --cached --no-color --no-ext-diff --no-textconv --no-prefix \
  --text --unified=0 --diff-filter=ACMRT >"$tmp/diff" || exit 1

# The added lines, and "file:line" for each in the same order, so a path is never searched as text.
# NULs become spaces: awk would cut the line at one.
: >"$tmp/where"
LC_ALL=C tr '\000' ' ' <"$tmp/diff" | LC_ALL=C awk -v where="$tmp/where" '
  /^diff --git / { hunk = 0; next }
  !hunk && /^\+\+\+ / { file = substr($0, 5); sub(/\t$/, "", file); next }
  /^@@ / { split($3, range, ","); line = substr(range[1], 2) + 0; hunk = 1; next }
  hunk && /^\+/ { print substr($0, 2); print file ":" line >where; line++ }
' >"$tmp/added" || exit 1

# A UTF-8 locale, or -i would not match Þ with þ under LANG=C. grep exits 1 for no match; anything
# higher means the check did not run.
find_listed() {
  LC_ALL=C.UTF-8 grep -a -i -F -f "$tmp/patterns" "$@"
  [ $? -le 1 ]
}
find_listed "$tmp/names" >"$tmp/name-hits" || exit 1
find_listed -n "$tmp/added" >"$tmp/line-hits" || exit 1

[ -s "$tmp/name-hits" ] || [ -s "$tmp/line-hits" ] || exit 0

# Say where, never what.
echo "Commit stopped: a string listed in $list is in:" >&2
cat "$tmp/name-hits" >&2
cut -d: -f1 "$tmp/line-hits" | awk 'NR == FNR { hit[$1]; next } FNR in hit' - "$tmp/where" >&2
echo "This repo is public. Use an invented value instead." >&2
exit 1
