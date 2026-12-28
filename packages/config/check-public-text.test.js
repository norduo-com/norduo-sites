// .claude/hooks/check-public-text.mjs: PR and issue text is checked before `gh` posts it.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const hook = join(import.meta.dirname, '../../.claude/hooks/check-public-text.mjs')

// Invented, like everything the list holds in these tests.
const listed = ['Zyxa Invented', '000111-2222']

let root
let env

function write(name, text) {
  mkdirSync(dirname(join(root, name)), { recursive: true })
  writeFileSync(join(root, name), text)
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'public-text-'))
  write('list.txt', `${listed.join('\n')}\n`)
  write('body.md', 'Nothing to see.\n')
  write('bad.md', '# Heading\n\nfor ZYXA invented\n')
  write('title.txt', 'fix: a typo\n')
  write('bad-title.txt', 'fix: Zyxa Invented\n')
  write('notes and more/bad.md', 'Kt. 000111-2222\n')
  write('sub/only-here.md', 'clean\n')
  // No real list: not under HOME, and not from the variable a developer may have set.
  env = { ...process.env, HOME: root, TMPDIR: root, NORDUO_PRIVATE_STRINGS: join(root, 'list.txt') }
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Runs the hook as Claude Code does, and returns why it refused, or '' when it stays silent. */
function refusal(command, { tool = 'Bash', vars } = {}) {
  const result = spawnSync(process.execPath, [hook], {
    env: { ...env, ...vars },
    input: JSON.stringify({ tool_name: tool, cwd: root, tool_input: { command } }),
    encoding: 'utf8',
  })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  if (!result.stdout) return ''
  const { permissionDecision, permissionDecisionReason } = JSON.parse(
    result.stdout,
  ).hookSpecificOutput
  expect(permissionDecision).toBe('deny')
  return permissionDecisionReason
}

const create = 'gh pr create --title "fix: a typo"'
const review = 'gh api --method POST repos/norduo-com/norduo-sites/pulls/12/reviews --input -'

describe('.claude/hooks/check-public-text.mjs', { timeout: 60_000 }, () => {
  it.each([
    ['a clean body file and title', `${create} --body-file body.md`],
    ['the short flags', 'gh issue create -t "a typo" -F body.md'],
    ['the title read from a file', 'gh pr create --title "$(cat title.txt)" -F body.md'],
    ['a change of base, with no text', 'gh pr edit 12 --base main'],
    ['labels only', 'gh issue edit 3 --add-label bug --remove-label needs-triage'],
    ['a PR filled from its commits', 'gh pr create --draft --fill --base main'],
    ['a read', 'gh pr view 12 --json body,title'],
    ['the check before the post', 'sh check.sh body.md && gh pr create -t ok -F body.md'],
    ['output sent elsewhere', 'gh pr comment 12 -F body.md > out.log 2>&1'],
    ['a copy of the body made first', 'cp body.md copy.md && gh pr comment 12 -F body.md'],
    ['no body, from /dev/null', 'gh pr create -t ok -F /dev/null'],
    [
      "the reviewer's post",
      `${review} --jq '.id' <<'AO_REVIEW_EOF'\n{"body":"gh pr create --body x"}\nAO_REVIEW_EOF`,
    ],
    ["the reviewer's printf form", `printf '%s' '{"body":"gh pr comment -b x"}' | ${review}`],
    ['a commit message that names the flag', 'git commit -m "docs: gh pr create --body x"'],
    ['a search for it', "rg 'gh pr create --body' docs"],
    ['a file that quotes it', 'cat > notes.md <<EOF\ngh issue comment 1 --body hi\nEOF'],
    ['a shell comment', 'ls # then: gh pr create --body x'],
    ['a comment edit through the API', 'gh api -X PATCH repos/o/r/issues/comments/1 -F body=@b'],
  ])('says nothing about %s', (_, command) => {
    expect(refusal(command)).toBe('')
  })

  it.each([
    ['--body', `${create} --body "text"`],
    ['--body=', `${create} --body="text"`],
    ['-b', 'gh pr comment 12 -b "text"'],
    ['-b attached', 'gh issue comment 12 -btext'],
    ['-b in a group', 'gh pr create -db "text"'],
    ['a heredoc as the body', `${create} --body "$(cat <<'EOF'\nit's (done)\nEOF\n)"`],
    ['-R before the subcommand', 'gh -R o/r pr create -b "text"'],
    ['--repo= before the subcommand', 'gh --repo=o/r issue comment 1 -b "text"'],
    ['-R between the subcommands', 'gh pr -R o/r comment 1 -b "text"'],
    ['the alias of create', 'gh issue new -t ok -b "text"'],
    ['an edit', 'gh issue edit 1 --body "text"'],
    ['a chain', `git push -u origin x && ${create} --body "text"`],
    ['another line', 'git status\ngh pr comment 1 -b "text"'],
    ['a continued line', 'gh pr comment 1 \\\n  --body "text"'],
    ['a substitution', 'url=$(gh pr create -t ok -b "text")'],
    ['a quoted substitution', 'echo "$(gh pr comment 1 -b text)"'],
    ['backquotes', 'echo `gh pr comment 1 -b text`'],
    ['a condition', 'if true; then gh pr comment 1 -b "text"; fi'],
    ['a variable before gh', 'GH_REPO=o/r gh pr comment 1 -b "text"'],
    ['a path to gh', '/opt/homebrew/bin/gh pr comment 1 -b "text"'],
    ['a timeout', 'timeout 60 gh pr comment 1 -b "text"'],
    ['a timeout with options', 'timeout -k 5 --foreground 60 gh pr comment 1 -b "text"'],
  ])('refuses an inline body: %s', (_, command) => {
    expect(refusal(command)).toMatch(/: inline text isn't checked\..*--body-file/)
  })

  it.each([
    ['--body-file', `${create} --body-file bad.md`],
    ['--body-file=', `${create} --body-file=bad.md`],
    ['-F', 'gh issue comment 1 -F bad.md'],
    ['-F attached', 'gh issue comment 1 -Fbad.md'],
    ['a quoted path with spaces', 'gh pr comment 1 -F "notes and more/bad.md"'],
    ['an escaped path', 'gh pr comment 1 -F notes\\ and\\ more/bad.md'],
    ['$TMPDIR', 'gh pr comment 1 -F "$TMPDIR/bad.md"'],
    ['~', 'gh pr comment 1 -F ~/bad.md'],
    ['a folder entered first', 'cd "notes and more" && gh pr comment 1 -F bad.md'],
    ['pushd', 'pushd "notes and more" >/dev/null && gh pr comment 1 -F bad.md'],
    ['builtin cd', 'builtin cd "notes and more" && gh pr comment 1 -F bad.md'],
    ['a later command', 'gh pr comment 1 -F body.md; gh pr comment 2 -F bad.md'],
  ])('refuses a listed string in the body file: %s', (_, command) => {
    const reason = refusal(command)
    expect(reason).toMatch(/(--body-file|-F): Stopped:/)
    expect(reason).toMatch(/bad\.md:\d/)
    expect(reason).not.toMatch(/zyxa|000111/i)
  })

  it.each([
    ['--title', 'gh pr create --title "fix: Zyxa Invented" -F body.md', '--title'],
    ['--title=', "gh pr edit 1 --title='for zyxa invented'", '--title'],
    ['-t', 'gh issue create -t "kt 000111-2222" -F body.md', '-t'],
    ['-t attached', 'gh issue edit 1 -t"Zyxa Invented"', '-t'],
    ['a title with a newline', "gh issue edit 1 --title $'fix\\nZyxa Invented'", '--title'],
  ])('refuses a listed string in the title: %s', (_, command, flag) => {
    const reason = refusal(command)
    expect(reason).toContain(`${flag}: the title holds a string`)
    expect(reason).not.toMatch(/zyxa|000111/i)
  })

  it.each([
    'gh issue edit 1 --title "$(cat bad-title.txt)"',
    'gh issue edit 1 --title="$(cat bad-title.txt)"',
    'gh issue edit 1 -t"$(cat bad-title.txt)"',
  ])('refuses a listed string in a title read from a file: %s', (command) => {
    const reason = refusal(command)
    expect(reason).toContain('bad-title.txt:1')
    expect(reason).not.toMatch(/zyxa/i)
  })

  it('names every flag that matched', () => {
    const reason = refusal('gh pr create -t "Zyxa Invented" -F bad.md')
    expect(reason).toContain('-t: the title')
    expect(reason).toContain('-F: Stopped')
  })

  it.each([
    [
      'standard input',
      `${create} --body-file - <<'EOF'\ntext\nEOF`,
      "standard input isn't checked",
    ],
    [
      'standard input by its path',
      `${create} --body-file /dev/stdin <<'EOF'\nZyxa Invented\nEOF`,
      "standard input isn't checked",
    ],
    ['a file descriptor', `${create} -F /dev/fd/0`, "standard input isn't checked"],
    [
      'standard input from its folder',
      'cd /dev && gh pr comment 1 -F stdin',
      "input isn't checked",
    ],
    ['a folder left again', 'popd && gh pr comment 1 -F body.md', "path can't be read"],
    ['a folder from the stack', 'pushd +1 && gh pr comment 1 -F body.md', "path can't be read"],
    ['a variable as the path', `${create} -F "$BODY"`, "path can't be read"],
    ['a command as the path', `${create} -F "$(mktemp)"`, "path can't be read"],
    ['no path', 'gh pr comment 1 --body-file', "path can't be read"],
    ['an unknown folder', 'cd "$DIR" && gh pr comment 1 -F body.md', "path can't be read"],
    ['a missing file', `${create} -F absent.md`, 'there is no file'],
    ['a file left in its folder', '(cd sub); gh pr comment 1 -F only-here.md', 'there is no file'],
    ['a variable as the title', 'gh pr edit 1 --title "$TITLE"', "variable or command can't"],
    ['a command as the title', 'gh pr edit 1 --title "v $(date)"', "variable or command can't"],
    [
      'a command attached to -t',
      'gh pr edit 1 -t"$(date)" -F body.md',
      "variable or command can't",
    ],
    ['text around a file', 'gh pr edit 1 -t "v $(cat title.txt)"', "variable or command can't"],
    [
      'a heredoc written in the same command',
      'cat > body.md <<EOF\ntext\nEOF\ngh pr comment 1 -F body.md',
      'the same command writes',
    ],
    ['an appended line', 'echo x >> body.md && gh pr comment 1 -F body.md', 'same command writes'],
    ['tee', 'echo x | tee body.md && gh pr comment 1 -F body.md', 'same command writes'],
    ['a copy', 'cp bad.md body.md && gh pr comment 1 -F body.md', 'same command writes'],
    ['sed in place', "sed -i '' s/a/b/ body.md; gh pr comment 1 -F body.md", 'same command writes'],
  ])('refuses text it cannot check: %s', (_, command, why) => {
    expect(refusal(command)).toContain(why)
  })

  it('does nothing without the list, as the commit hook', () => {
    const vars = { NORDUO_PRIVATE_STRINGS: join(root, 'absent.txt') }
    expect(refusal(`${create} --body "Zyxa Invented"`, { vars })).toBe('')
    expect(refusal(`${create} -F bad.md`, { vars })).toBe('')
  })

  it('looks only at Bash commands', () => {
    expect(refusal(`${create} --body text`, { tool: 'Write' })).toBe('')
  })

  it('says it failed, without quoting its input, and does not block', () => {
    const result = spawnSync(process.execPath, [hook], {
      env,
      input: 'Zyxa Invented',
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toMatch(/not checked/)
    expect(result.stderr).not.toMatch(/zyxa/i)
  })

  it('runs on every Bash command in this project', () => {
    const settings = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../.claude/settings.json'), 'utf8'),
    )
    const commands = settings.hooks.PreToolUse.filter(({ matcher }) => matcher === 'Bash').flatMap(
      ({ hooks }) => hooks.map(({ command }) => command),
    )
    expect(commands.join('\n')).toContain('.claude/hooks/check-public-text.mjs')
  })
})
