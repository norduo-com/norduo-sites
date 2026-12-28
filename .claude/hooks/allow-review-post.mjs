// PreToolUse hook: lets Orchestrator's reviewer make its two writes without a permission
// prompt: posting a review on a PR of this repo, and recording the result with Orchestrator. It
// answers "allow" to those commands and says nothing about any other, which leaves them to the
// normal permission rules. A permission rule can't do this: its `*` would also match a second
// --method, a sub-path, a flag that reads a file or a chained command.
import { readFileSync } from 'node:fs'

const post = String.raw`gh api --method POST repos/norduo-com/norduo-sites/pulls/[1-9]\d*/reviews --input - --jq '\.id'`
const submit = String.raw`ao review submit --session norduo-sites-\d+ --run [0-9a-f-]{36} --verdict (?:approved|changes_requested)(?: --review-id \d+)? --body -`

// The two forms in the reviewer's task: a quoted heredoc, and its printf fallback. The shell
// expands nothing inside either.
const open = String.raw` <<'AO_REVIEW_EOF'\n`
const close = String.raw`AO_REVIEW_EOF\n?$`
const printed = String.raw`^printf '%s' '([^']*(?:'\\''[^']*)*)' \| `
// The review's JSON is one line.
const heredoc = new RegExp(String.raw`^${post}${open}([^\n]*)\n${close}`)
const piped = new RegExp(String.raw`${printed}${post}\n?$`)
// The result is Markdown: any lines but one that would end the heredoc early.
const recorded = [
  new RegExp(String.raw`^${submit}${open}(?:(?!AO_REVIEW_EOF\n)[^\n]*\n)*${close}`),
  new RegExp(String.raw`${printed}${submit}\n?$`),
]

/** COMMENT neither approves nor blocks a PR, and is the only event the reviewer's task uses. */
function isComment(json) {
  if (JSON.parse(json).event !== 'COMMENT') return false
  // JSON.parse keeps the last of a repeated key and GitHub might not, so `event` appears once.
  const strings = json.matchAll(/("[^"\\]*(?:\\.[^"\\]*)*")(\s*:)?/g)
  return [...strings].filter(([, s, colon]) => colon && JSON.parse(s) === 'event').length === 1
}

try {
  const { tool_name, tool_input } = JSON.parse(readFileSync(0, 'utf8'))
  const { command } = tool_input
  const json = heredoc.exec(command)?.[1] ?? piped.exec(command)?.[1].replaceAll(`'\\''`, `'`)
  // Orchestrator sets the variable in reviewer sessions only.
  if (
    process.env.AO_REVIEW_SESSION_ID &&
    tool_name === 'Bash' &&
    (recorded.some((form) => form.test(command)) || isComment(json))
  ) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: "Orchestrator's reviewer writing its review.",
        },
      }),
    )
  }
} catch {
  // Neither command: stay silent.
}
