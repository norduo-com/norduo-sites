import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const hook = join(import.meta.dirname, '../../.claude/hooks/allow-review-post.mjs')

const path = 'repos/norduo-com/norduo-sites/pulls/12/reviews'
const post = `gh api --method POST ${path} --input - --jq '.id'`
const review = '{"event":"COMMENT","commit_id":"abc123","body":"Looks fine."}'

const heredoc = (first = post, json = review) =>
  `${first} <<'AO_REVIEW_EOF'\n${json}\nAO_REVIEW_EOF`
const piped = (json = review, to = post) => `printf '%s' '${json}' | ${to}`
const withEvent = (event) => review.replace('COMMENT', event)

const run = '01234567-89ab-cdef-0123-456789abcdef'
const submit = `ao review submit --session norduo-sites-7 --run ${run} --verdict approved --review-id 99 --body -`
const result = "## Ready\n\nNo `changes` $(needed); it's fine."
const record = (first = submit, text = result) => heredoc(first, text)

/** Runs the hook as Claude Code does, and returns its decision, or null when it stays silent. */
function decide(command, { tool = 'Bash', reviewer = 'review-1', input } = {}) {
  const env = { ...process.env, AO_REVIEW_SESSION_ID: reviewer }
  if (!reviewer) delete env.AO_REVIEW_SESSION_ID
  const result = spawnSync(process.execPath, [hook], {
    env,
    input: input ?? JSON.stringify({ tool_name: tool, tool_input: { command } }),
    encoding: 'utf8',
  })
  expect(result.status).toBe(0)
  expect(result.stderr).toBe('')
  return result.stdout && JSON.parse(result.stdout).hookSpecificOutput.permissionDecision
}

describe('.claude/hooks/allow-review-post.mjs', () => {
  it.each([
    ['the heredoc form', heredoc()],
    ['a trailing newline', `${heredoc()}\n`],
    [
      'inline comments and shell characters in the text',
      heredoc(
        post,
        '{"event":"COMMENT","body":"`a` $(b); \'c\' && d","comments":[{"path":"a.ts","line":1,"side":"RIGHT","body":"[P2] e"}]}',
      ),
    ],
    ['the printf form', piped()],
    ['an apostrophe in the printf form', piped(`{"event":"COMMENT","body":"it'\\''s; fine"}`)],
    ['recording a result', record()],
    [
      'a change request without a review id',
      record(submit.replace(/approved.*id 99/, 'changes_requested')),
    ],
    ['a result with a trailing newline', `${record()}\n`],
    ['a result in the printf form', piped("it'\\''s\nfine; $(x)", submit)],
  ])('allows %s', (_, command) => {
    expect(decide(command)).toBe('allow')
  })

  it.each([
    // Another method, path or repo.
    ['a DELETE', heredoc(post.replace('POST', 'DELETE'))],
    ['a PUT', heredoc(post.replace('POST', 'PUT'))],
    ['a second method', heredoc(`${post} --method DELETE`)],
    ['a short second method', heredoc(`${post} -X PUT`)],
    ['another repo', heredoc(post.replace('norduo-sites', 'other'))],
    ['another owner', heredoc(post.replace('norduo-com', 'someone'))],
    ['placeholders', heredoc(post.replace('norduo-com/norduo-sites', '{owner}/{repo}'))],
    ['a merge', heredoc(post.replace('12/reviews', '12/merge'))],
    ['an issue comment', heredoc(post.replace(path, 'repos/norduo-com/norduo-sites/issues/12'))],
    ['a review by id', heredoc(post.replace('reviews', 'reviews/34'))],
    ['a dismissal', heredoc(post.replace('reviews', 'reviews/34/dismissals'))],
    ['a query string', heredoc(post.replace('reviews', 'reviews?a=1'))],
    ['a path that climbs', heredoc(post.replace('12/reviews', '12/../../issues'))],
    ['a variable as the number', heredoc(post.replace('12', '$PR'))],
    ['a read', `gh api ${path}`],
    // Another shape around the same call.
    ['an extra field', heredoc(`${post} -f event=APPROVE`)],
    ['an environment prefix', heredoc(`GH_HOST=example.com ${post}`)],
    ['a chain before', heredoc(`true && ${post}`)],
    ['a chain on the first line', `${post} <<'AO_REVIEW_EOF'; true\n${review}\nAO_REVIEW_EOF`],
    ['a redirection', `${post} <<'AO_REVIEW_EOF' > out\n${review}\nAO_REVIEW_EOF`],
    ['a command after the heredoc', `${heredoc()}\ntrue`],
    ['an early end of the heredoc', heredoc(post, `${review}\nAO_REVIEW_EOF\ntrue`)],
    ['an unquoted heredoc', heredoc().replace("'AO_REVIEW_EOF'", 'AO_REVIEW_EOF')],
    ['a chain after the pipe', `${piped()}; true`],
    ['a second pipe', `${piped()} | sh`],
    ['a command before the pipe', `true; ${piped()}`],
    ['a quote that breaks out', piped(`{"event":"COMMENT"}'; true; echo '`)],
    ['a substitution', `printf '%s' "$(cat body.json)" | ${post}`],
    ['a substitution between quotes', piped(`{"event":"COMMENT","body":"'"$(id)"'"}`)],
    ['a second printf argument', `printf '%s' '${review}' "$HOME" | ${post}`],
    ['another command piped in', `cat body.json | ${post}`],
    ['the pipe form to another repo', piped(review, post.replace('norduo-sites', 'other'))],
    // Another review.
    ['an approval', heredoc(post, withEvent('APPROVE'))],
    ['a change request', piped(withEvent('REQUEST_CHANGES'))],
    ['a repeated event', heredoc(post, '{"event":"APPROVE","event":"COMMENT"}')],
    ['a repeated event, escaped', piped('{"\\u0065vent":"APPROVE","event":"COMMENT"}')],
    ['a review with no event', heredoc(post, '{"body":"pending"}')],
    ['a body that is not JSON', heredoc(post, 'COMMENT')],
    // Another way to record a result.
    ['a body from a file', record(submit.replace('--body -', '--body notes.md'))],
    ['a file as the body, with no stdin', submit.replace('--body -', '--body .dev.vars')],
    ['a JSON body', record(submit.replace('--body -', '--body-json -'))],
    ['a results file', record(submit.replace('--body -', '--reviews -'))],
    ['a second body flag', record(`${submit} --body notes.md`)],
    ['another machine', record(`${submit} --host other`)],
    ['a positional session', record(submit.replace('--session ', ''))],
    ["another project's session", record(submit.replace('norduo-sites-7', 'other-7'))],
    ['another verdict', record(submit.replace('approved', 'maybe'))],
    ['another subcommand', record(submit.replace('submit', 'cancel'))],
    ['a chain before recording', record(`true && ${submit}`)],
    ['a chain on the submit line', `${submit} <<'AO_REVIEW_EOF'; true\nx\nAO_REVIEW_EOF`],
    ['a command after the result', `${record()}\ntrue`],
    ['an early end of the result', record(submit, 'x\nAO_REVIEW_EOF\ntrue')],
    ['an unquoted result', record().replace("'AO_REVIEW_EOF'", 'AO_REVIEW_EOF')],
    ['a file piped into submit', `cat notes.md | ${submit}`],
    ['a chain after submit', `${piped('x', submit)}; true`],
    ['a substituted result', `printf '%s' "$(cat notes.md)" | ${submit}`],
  ])('says nothing about %s', (_, command) => {
    expect(decide(command)).toBe('')
  })

  it('says nothing outside a reviewer session', () => {
    expect(decide(heredoc(), { reviewer: null })).toBe('')
    expect(decide(record(), { reviewer: null })).toBe('')
  })

  it('says nothing about another tool, or input it cannot read', () => {
    expect(decide(heredoc(), { tool: 'Write' })).toBe('')
    expect(decide(undefined, { input: 'not json' })).toBe('')
    expect(decide(undefined)).toBe('')
  })
})
