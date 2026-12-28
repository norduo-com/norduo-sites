#!/bin/sh
# Fresh worktrees have no node_modules, so typecheck and tests fail until pnpm install runs.
cd "$CLAUDE_PROJECT_DIR" || exit 0
if [ ! -d node_modules ]; then
  if pnpm install --frozen-lockfile >/dev/null 2>&1; then
    echo "Ran pnpm install (this checkout had no node_modules)."
  else
    echo "pnpm install --frozen-lockfile failed; run it yourself to see why."
  fi
fi
# Git doesn't copy ignored files into a worktree: link the Access service token
# (docs/ops.md, "Behind Access") from the main checkout so previews can be checked.
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)")
if [ ! -e .env.access ] && [ -f "$main/.env.access" ]; then
  ln -s "$main/.env.access" .env.access && echo "Linked .env.access from the main checkout."
fi
# A worktree can start from an old main, so a merged blocker's code isn't there yet.
if git fetch --quiet origin main 2>/dev/null; then
  behind=$(git rev-list --count HEAD..origin/main 2>/dev/null || echo 0)
  if [ "$behind" -gt 0 ]; then
    # A pushed branch is merged into, since a rebase would need a force-push. An upstream of main
    # doesn't mean pushed: a session branch cut from origin/main has one from the start.
    how=rebase
    branch=$(git symbolic-ref --quiet --short HEAD)
    case $(git config "branch.$branch.merge" 2>/dev/null) in
      '' | refs/heads/main) ;;
      *) how=merge ;;
    esac
    # A stacked branch has to stay on its base, so name the other remote branches that hold its
    # first commit past main. History can't say which is the base once that one has moved on.
    first=$(git rev-list --reverse --topo-order origin/main..HEAD 2>/dev/null | head -n 1)
    shared=
    if [ -n "$first" ]; then
      shared=$(git for-each-ref --contains="$first" --format='%(refname:short)' refs/remotes/origin |
        grep -vxF "origin/$branch" | paste -sd ' ' -)
    fi
    if [ -n "$shared" ]; then
      echo "This branch is $behind commits behind origin/main, and has unmerged commits also on $shared. If it is stacked on one of those, stay on it; otherwise git $how origin/main before building."
    else
      echo "This branch is $behind commits behind origin/main: git $how origin/main before building."
    fi
  fi
fi
# .dev.vars turns Access off and builds bundle it. A worktree without one gets the example's copy:
# nothing is deployed from a worktree, and predeploy.sh refuses a checkout that has one. The main
# checkout's is never created, and an existing one is never edited; the check below only says
# when it is missing or older than the example.
vars=sites/berghald/.dev.vars
gitdir=$(git rev-parse --path-format=absolute --git-dir 2>/dev/null)
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
if [ ! -e "$vars" ] && [ "$gitdir" != "$common" ]; then
  cp "$vars.example" "$vars" && echo "Copied $vars.example to $vars (local mode, no Access check)."
fi
sh sites/berghald/scripts/check-dev-vars.sh || true
