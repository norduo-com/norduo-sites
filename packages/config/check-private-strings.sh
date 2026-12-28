#!/bin/sh
# Refuses a private string (a client's name, address, ID number and the like) in text about to be
# published. The list is kept outside this public repo, one string per line, at
# $NORDUO_PRIVATE_STRINGS or the default below. Without the file (CI, other machines) this does nothing.
# Ignoring case, it looks at:
#   (no argument)     pre-commit: the names of added files and the lines a commit adds
#   --message <file>  commit-msg: the commit message
#   <file>...         any other text, such as a PR or issue body before posting it ("-" is stdin)
#   --has-list        nothing: succeeds if this machine has the list (.claude/hooks/check-public-text.mjs)
list=${NORDUO_PRIVATE_STRINGS:-$HOME/repos/norduo-content/norduo/private-strings.txt}
if [ "${1-}" = --has-list ]; then
  [ -e "$list" ]
  exit
fi
[ -e "$list" ] || exit 0

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT

# A blank line would match everything, so drop them, with stray spaces, CRs and a byte-order mark.
bom=$(printf '\357\273\277')
LC_ALL=C sed -e "1s/^$bom//" -e 's/^[[:space:]]*//; s/[[:space:]]*$//; /^$/d' "$list" \
  >"$tmp/patterns" || exit 1
[ -s "$tmp/patterns" ] || exit 0

# A UTF-8 locale, or -i would not match Þ with þ under LANG=C. grep exits 1 for no match; anything
# higher means the check did not run.
find_listed() {
  LC_ALL=C.UTF-8 grep -a -i -F -f "$tmp/patterns" "$@"
  [ $? -le 1 ]
}

# Say where, never what.
stop() {
  echo "Stopped: a string listed in $list is in:" >&2
  cat >&2
  echo "This repo is public. Use an invented value instead." >&2
  exit 1
}

if [ "${1-}" = --message ]; then
  # After an editor, leave out `commit -v`'s diff below the scissors line: it holds removed lines,
  # and git drops it. GIT_EDITOR is ":" when there is no editor. "#" lines are checked, as some
  # cleanup settings keep them.
  drop=
  [ "${GIT_EDITOR-}" = : ] || drop='/^# -\{24\} >8 -\{24\}$/,$d'
  LC_ALL=C sed -e "$drop" "$2" >"$tmp/commit message" || exit 1
  cd "$tmp" || exit 1
  set -- 'commit message'
fi

if [ $# -gt 0 ]; then
  find_listed -H -n -- "$@" >"$tmp/hits" || exit 1
  [ -s "$tmp/hits" ] || exit 0
  cut -d: -f1,2 "$tmp/hits" | stop
  exit 1
fi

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

find_listed "$tmp/names" >"$tmp/name-hits" || exit 1
find_listed -n "$tmp/added" >"$tmp/line-hits" || exit 1

[ -s "$tmp/name-hits" ] || [ -s "$tmp/line-hits" ] || exit 0

{
  cat "$tmp/name-hits"
  cut -d: -f1 "$tmp/line-hits" | awk 'NR == FNR { hit[$1]; next } FNR in hit' - "$tmp/where"
} | stop
