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
  ])('says nothing about %s', (_, command) => {
    expect(decide(command)).toBe('')
  })

  it('says nothing outside a reviewer session', () => {
    expect(decide(heredoc(), { reviewer: null })).toBe('')
  })

  it('says nothing about another tool, or input it cannot read', () => {
    expect(decide(heredoc(), { tool: 'Write' })).toBe('')
    expect(decide(undefined, { input: 'not json' })).toBe('')
    expect(decide(undefined)).toBe('')
  })
})
