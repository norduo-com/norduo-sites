// Splits a Bash command into its simple commands, enough for a hook to see which program gets
// which arguments. Not a shell: it knows quotes, substitutions, heredocs, comments, redirections
// and operators, and expands only ~, $HOME and $TMPDIR.
import { homedir } from 'node:os'

const known = new Map([
  ['HOME', homedir()],
  ['TMPDIR', process.env.TMPDIR],
])

/**
 * The commands of `source` in the order they would run, as `{ words, writes }` (`writes` are the
 * words output is redirected to), with 'open' and 'close' around each subshell. A word is
 * `{ text, dynamic, catOf }`: `dynamic` when part of it is only known once the shell runs it, and
 * `catOf` the file's word when the value ends with `$(cat <file>)`: all of it when `text` is `$()`.
 */
export function shellCommands(source) {
  const found = []
  const heredocs = []
  let at = 0

  /** Takes what the sticky `pattern` matches here. */
  function take(pattern) {
    pattern.lastIndex = at
    const match = pattern.exec(source)
    if (match) at = pattern.lastIndex
    return match
  }

  /** The bodies of the heredocs opened on the line that just ended. */
  function skipHeredocs() {
    for (const { delimiter, tabs } of heredocs.splice(0)) {
      let line
      do line = take(/([^\n]*)\n?/y)[1]
      while ((tabs ? line.replace(/^\t+/, '') : line) !== delimiter && at < source.length)
    }
  }

  function subshell(end) {
    const start = found.length
    found.push('open')
    run(end)
    found.push('close')
    return found.slice(start + 1, -1)
  }

  /** Reads commands up to `end` (a closing `)` or backquote), or to the end of the source. */
  function run(end) {
    let command = { words: [], writes: [] }
    let word = null
    let redirect = null

    function add(text) {
      word ??= { text: '', dynamic: false }
      if (text) delete word.catOf
      word.text += text
    }

    function endWord() {
      if (!word) return
      if (!redirect) command.words.push(word)
      else if (redirect.includes('>')) command.writes.push(word)
      redirect = null
      word = null
    }

    function endCommand() {
      endWord()
      redirect = null
      if (command.words.length || command.writes.length) found.push(command)
      command = { words: [], writes: [] }
    }

    /** `$()` stands in the word's text for what the shell would put there. */
    function substitution(closing) {
      add('$()')
      word.dynamic = true
      const [first, ...more] = subshell(closing)
      const [program, file, ...others] = first?.words ?? []
      if (!more.length && program?.text === 'cat' && file && !others.length) word.catOf = file
    }

    function dollar(inQuotes) {
      const ansi = !inQuotes && take(/\$'((?:[^'\\]|\\[^])*)'/y)
      if (ansi) {
        add(ansi[1].replace(/\\([^])/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c))
      } else if (take(/\$\(\([^]*?\)\)/y)) {
        add('$()')
        word.dynamic = true
      } else if (take(/\$\(/y)) {
        substitution(')')
      } else {
        const variable = take(/\$(?:\{(\w+)\}|(\w+)|\{[^}]*\}|[@*#?$!-])/y)
        if (!variable) {
          add('$')
          at++
          return
        }
        const value = known.get(variable[1] ?? variable[2])
        add(value ?? variable[0])
        if (value === undefined) word.dynamic = true
      }
    }

    function doubleQuoted() {
      add('')
      at++
      while (at < source.length && source[at] !== '"') {
        const escaped = take(/\\([$`"\\\n])/y)
        if (escaped) add(escaped[1] === '\n' ? '' : escaped[1])
        else if (source[at] === '$') dollar(true)
        else if (take(/`/y)) substitution('`')
        else add(source[at++])
      }
      at++
    }

    function redirection() {
      // The digit of `2>` belongs to the operator.
      if (word && /^\d+$/.test(word.text)) word = null
      endWord()
      const heredoc = take(/<<(?!<)(-?)[ \t]*(['"]?)\\?([\w.-]+)\2/y)
      if (heredoc) heredocs.push({ delimiter: heredoc[3], tabs: heredoc[1] === '-' })
      else redirect = take(/&?>>?[|&]?|<<<|<&?|</y)[0]
    }

    while (at < source.length) {
      const c = source[at]
      if (c === end) {
        at++
        break
      }
      if (c === ' ' || c === '\t') {
        endWord()
        at++
      } else if (c === '\\') {
        if (source[at + 1] !== '\n') add(source[at + 1] ?? '')
        at += 2
      } else if (c === "'") {
        const [, text] = take(/'([^']*)'?/y)
        add(text)
      } else if (c === '"') doubleQuoted()
      else if (c === '$') dollar(false)
      else if (take(/`/y)) substitution('`')
      else if (c === '#' && !word) take(/[^\n]*/y)
      else if (c === '\n') {
        endCommand()
        at++
        skipHeredocs()
      } else if (c === '<' || c === '>' || (c === '&' && source[at + 1] === '>')) redirection()
      else if (c === ';' || c === '&' || c === '|' || c === ')') {
        endCommand()
        at++
      } else if (c === '(') {
        endCommand()
        at++
        subshell(')')
      } else if (c === '~' && !word && /^[/\s;&|)]?$/.test(source[at + 1] ?? '')) {
        add(homedir())
        at++
      } else {
        add(c)
        at++
      }
    }
    endCommand()
  }

  run()
  return found
}
