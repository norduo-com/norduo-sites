// PreToolUse hook: before `gh pr|issue create|edit|comment` posts text to this public repo, runs
// the private-strings check the git hooks run on commits (packages/config/check-private-strings.sh)
// on the body file and the title, and refuses text it can't check. It says which flag or file,
// never what matched. Without the list (other machines) it does nothing, like the commit hook.
// It guards against forgetting, not against someone getting round it.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

import { shellCommands } from './shell-commands.mjs'

const script = join(import.meta.dirname, '../../packages/config/check-private-strings.sh')
const check = (args, input) =>
  spawnSync('sh', [script, ...args], { input, encoding: 'utf8', timeout: 5000 })

const textFlags = {
  '--body': 'body',
  '-b': 'body',
  '--body-file': 'file',
  '-F': 'file',
  '--title': 'title',
  '-t': 'title',
}
// The short flags of these commands that take no value: draft, editor, fill and web.
const switches = 'defw'
// Words that can stand before a command's name.
const prefixes = new Set(
  'if then else elif while until do ! { time command builtin exec env nohup'.split(' '),
)

function withoutPrefixes(words) {
  let start = 0
  while (start < words.length) {
    const { text } = words[start]
    if (prefixes.has(text) || /^\w+\+?=/.test(text)) start++
    else if (text === 'timeout') {
      start++
      // Its options (-k and -s take a value), then the duration.
      while (words[start]?.text.startsWith('-')) start += /^-[ks]$/.test(words[start].text) ? 2 : 1
      start++
    } else break
  }
  return words.slice(start)
}

/** The text flags `gh` got, as `{ flag, value }`, if these arguments post to a PR or an issue. */
function postedText(args) {
  const positional = []
  const texts = []
  for (let i = 0; i < args.length; i++) {
    const { text } = args[i]
    let flag
    let attached
    if (text.startsWith('--')) {
      const [, name, value] = /^([^=]*)(?:=([^]*))?$/.exec(text)
      if (name !== '--repo' && !(name in textFlags)) continue
      flag = name
      attached = value
    } else if (/^-[A-Za-z]/.test(text)) {
      // In a group such as `-dt`, the first flag that takes a value gets the rest.
      const n = [...text].findIndex((letter, i) => i > 0 && !switches.includes(letter))
      if (n < 0) continue
      flag = `-${text[n]}`
      attached = text.slice(n + 1).replace(/^=/, '') || undefined
    } else {
      positional.push(text)
      continue
    }
    const value = attached === undefined ? args[++i] : { ...args[i], text: attached }
    if (flag in textFlags) texts.push({ flag, value })
  }
  const [kind, verb] = positional
  const posts =
    ['pr', 'issue'].includes(kind) && ['create', 'new', 'edit', 'comment'].includes(verb)
  return posts ? texts : []
}

/** Why the command must not run, one line per text flag, or none. */
function problems(command, startFolder) {
  let folder = startFolder
  const outer = []
  const written = new Set()
  const found = new Set()

  /** The file a word names, or null when that can't be told before the command runs. */
  const pathOf = (word) =>
    !word || word.dynamic || (!folder && !isAbsolute(word.text))
      ? null
      : resolve(folder ?? '/', word.text)

  const standardInput = (flag) =>
    `${flag}: standard input isn't checked. Write the text to a file first.`

  function checkFile(flag, word) {
    const path = pathOf(word)
    if (!path) return `${flag}: the file's path can't be read from the command. Write it out.`
    // Here these are the hook's own streams, not what `gh` will read.
    if (/^\/(dev\/(stdin$|fd\/)|proc\/)/.test(path)) return standardInput(flag)
    const later = 'Write it in an earlier step, then post it.'
    if (written.has(path)) return `${flag}: the same command writes ${path}. ${later}`
    if (!existsSync(path)) return `${flag}: there is no file ${path} yet. ${later}`
    const { status, stderr } = check([path])
    return status === 0 ? null : `${flag}: ${stderr.trim() || 'the check did not run.'}`
  }

  function problem({ flag, value }) {
    const kind = textFlags[flag]
    if (kind === 'body')
      return `${flag}: inline text isn't checked. Write it to a file and post with --body-file <file>.`
    if (kind === 'file') return value?.text === '-' ? standardInput(flag) : checkFile(flag, value)
    if (value?.text === '$()' && value.catOf) return checkFile(flag, value.catOf)
    if (!value || value.dynamic)
      return `${flag}: a variable or command can't be checked. Write the title itself, or "$(cat <file>)".`
    const { status } = check(['-'], value.text)
    if (status === 0) return null
    if (status === null) return `${flag}: the check did not run. Try again.`
    return `${flag}: the title holds a string from the private list (or the check failed).`
  }

  for (const item of shellCommands(command)) {
    if (item === 'open') outer.push(folder)
    else if (item === 'close') folder = outer.pop()
    else {
      const [program, ...args] = withoutPrefixes(item.words)
      const name = basename(program?.text ?? '')
      // A change of folder that isn't one plain path leaves it unknown.
      if (name === 'cd' || name === 'pushd') {
        const [to, ...more] = args
        folder = to && !more.length && !/^[-+]/.test(to.text) ? pathOf(to) : null
      }
      if (name === 'popd') folder = null
      if (name === 'gh') for (const text of postedText(args)) found.add(problem(text))
      for (const target of item.writes) written.add(pathOf(target))
      // What else writes a file: the destination of cp and mv, and all that tee and sed -i name.
      const inPlace = name === 'sed' && args.some(({ text }) => text.startsWith('-i'))
      const targets =
        name === 'tee' || inPlace ? args : ['cp', 'mv'].includes(name) ? args.slice(-1) : []
      for (const target of targets) written.add(pathOf(target))
    }
  }
  found.delete(null)
  return [...found]
}

try {
  const { tool_name, tool_input, cwd } = JSON.parse(readFileSync(0, 'utf8'))
  const { command } = tool_input
  // Most commands stop here, before anything is parsed or started.
  if (
    tool_name === 'Bash' &&
    /\bgh\b[^]*\b(?:pr|issue)\b/.test(command) &&
    check(['--has-list']).status === 0
  ) {
    const reasons = problems(command, cwd)
    if (reasons.length) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: [
              'Not posted: this repo is public, so PR and issue text is checked first (docs/agents/issue-tracker.md).',
              ...reasons,
            ].join('\n'),
          },
        }),
      )
    }
  }
} catch {
  // Shown to the user without blocking the command. The error could quote the text, so it isn't.
  process.stderr.write('check-public-text: the hook failed, so this command was not checked.\n')
  process.exitCode = 1
}
