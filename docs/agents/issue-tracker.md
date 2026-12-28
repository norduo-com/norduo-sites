# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues on `norduo-com/norduo-sites`. Use the `gh` CLI for all operations.

**This repo is public, and so are its issues.** Issues hold build decisions only: never client pricing, business details, personal data, credentials or client photos.

**Check text before posting it** (issue, PR or comment): write the body, and any title, to files, run `sh packages/config/check-private-strings.sh <file>...`, and once that passes post with `--body-file <file>`.

A Claude hook (`.claude/hooks/check-public-text.mjs`) runs the same check on `gh pr|issue create|edit|comment`, so that a forgotten check still happens. It refuses `--body` and text it can't read before the command runs: write the body file in an earlier command, give its path literally, and pass a title literally or as `--title "$(cat <file>)"`. It sees nothing else that posts (`gh api`, `gh pr review`, `gh pr merge --body`, `--comment` on `close` or `reopen`): check that text yourself.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body-file <file>`.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`. Before building on it, bring your branch up to date with `origin/main` (step 1 below says how): a closed blocker's code must be in your base, or you build a second copy of it.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Comment on an issue**: `gh issue comment <number> --body-file <file>`
- **Edit a comment**: by its id, the number after `#issuecomment-` in its URL: `gh api -X PATCH repos/norduo-com/norduo-sites/issues/comments/<id> -F body=@<file>`. Never `gh issue comment --edit-last`: every agent and the owner post as one account, so it overwrites whoever commented last.
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number>`, after any closing comment (`--comment` skips the check).

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

## Opening a pull request

1. Before the first push, rebase on `origin/main` (`git fetch && git rebase origin/main`). Once the branch is pushed, merge `origin/main` into it instead (`git fetch && git merge origin/main`), so nothing is force-pushed. `main` only accepts an up-to-date PR with green checks.
2. After `gh pr create`, check `gh pr view <n> --json mergeable`. GitHub runs no `pull_request` workflow on a `CONFLICTING` PR: no checks, no preview, and nothing says why. Right after a push the answer can be stale: if it says `CONFLICTING` but `git merge-base --is-ancestor origin/main HEAD` succeeds, check again once `gh run list --commit <sha>` (the full hash, from `git rev-parse HEAD`) shows a run: by branch it can show the previous push's.
3. Write `Closes #<issue>` only if merging meets the ticket's "Done when"; while any of it is unmet, write `Refs #<issue>` or `Part of #<issue>`.
4. Steps only the owner can do (secrets, dashboard settings, DNS, a check on the live site) go as a checklist in an open `ready-for-human` issue before the merge, new or existing. A PR body or a closed ticket is not enough: nobody reads them again. The same goes for any finding left unfixed, from a review, a retro or your own work: it is in an open issue before the PR that closes its ticket is merged.
5. After pushing commits that change what ships, update the PR's title and body to match (`gh pr edit <n>`).
6. Wait with `gh pr checks <n> --watch > /dev/null; gh pr checks <n>` (a bare `--watch` reprints the whole table every few seconds). If `gh pr checks` reports no checks right after a push, it is not a failure: wait for the run to appear in `gh run list --commit <sha>` (the full hash, from `git rev-parse HEAD`), then check again (if none appears, see step 2). The preview link is the bot's comment on the PR (`gh pr view <n> --comments`).
7. After the merge, watch the main run quietly: `gh run list --branch main --limit 1`, then `gh run watch <id> --exit-status > /dev/null; gh run view <id> --json conclusion,jobs --jq '.conclusion, (.jobs[] | select(.conclusion != "success" and .conclusion != "skipped") | .name)'` (a bare `gh run watch` reprints every job each refresh). The change is live only once "Deploy sites" is green; a red main run deploys nothing.

A stacked PR, built on a branch that is not merged yet:

- Open it as a draft against that branch: `gh pr create --draft --base <parent-branch>`.
- Keep it up to date by merging its base in (`git fetch && git merge origin/<parent-branch>`), not by rebasing.
- Review it by number (`code-review medium <n>`), which reads `gh pr diff` and so uses the PR's own base. A branch name is compared with `main`, which reviews the parent PR too.
- Once the parent is merged, point it at `main` (`gh pr edit <n> --base main`) and merge `origin/main` in.

A PR that changes UI, before you call it done:

- Styling left for later gets a follow-up issue now, while the PR is unmerged; link it in the PR body.
- A screen the prototype draws is compared side by side, as screenshots, with the prototype's (Vefstjórn: [Admin screenshots](../ops.md#admin-screenshots)). The screenshots stay out of the repo and the PR.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). GitHub reports `issue_dependencies_summary.blocked_by` (open blockers only, the live gate). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body-file <answer-file>`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
