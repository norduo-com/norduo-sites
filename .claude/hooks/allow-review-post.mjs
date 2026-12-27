// PreToolUse hook: lets Orchestrator's reviewer post a review on a PR of this repo without a
// permission prompt. It answers "allow" to that one command and says nothing about any other,
// which leaves them to the normal permission rules. A permission rule can't do this: its `*`
// would also match a second --method, a sub-path or a chained command.
import { readFileSync } from 'node:fs'

const post = String.raw`gh api --method POST repos/norduo-com/norduo-sites/pulls/[1-9]\d*/reviews --input - --jq '\.id'`
// The two forms in the reviewer's task: a quoted heredoc holding one line, and its printf
// fallback. The shell expands nothing inside either.
const heredoc = new RegExp(String.raw`^${post} <<'AO_REVIEW_EOF'\n([^\n]*)\nAO_REVIEW_EOF\n?$`)
const piped = new RegExp(String.raw`^printf '%s' '([^']*(?:'\\''[^']*)*)' \| ${post}\n?$`)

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
  if (process.env.AO_REVIEW_SESSION_ID && tool_name === 'Bash' && isComment(json)) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: "Orchestrator's reviewer posting a PR review on this repo.",
        },
      }),
    )
  }
} catch {
  // Not that command: stay silent.
}
