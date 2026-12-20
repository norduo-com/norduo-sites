import { domainToASCII } from 'node:url'

/** The lines a state lost and gained, as "- line" and "+ line", in reading order. */
export function diffLines(before: string, after: string): string[] {
  const lines = (text: string) =>
    text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  const a = lines(before)
  const b = lines(after)
  // common[i][j]: how many lines a[i…] and b[j…] share, in order.
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  const at = (i: number, j: number) => common[i]?.[j] ?? 0
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = common[i]
      if (row) row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const changes: string[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++
      j++
    } else if (i < a.length && (j >= b.length || at(i + 1, j) >= at(i, j + 1))) {
      changes.push(`- ${a[i++] ?? ''}`)
    } else {
      changes.push(`+ ${b[j++] ?? ''}`)
    }
  }
  return changes
}

const listed = (list: string) =>
  list
    .split('\n')
    .map((value, index) => ({ value: value.trim().toLowerCase(), entry: index + 1 }))
    .filter(({ value }) => value)
    .map((item) => ({ ...item, pattern: pattern(item.value) }))

/** URLs percent-encode spaces and letters like Þ, and a listed string must be found in them. */
const decoded = (text: string) =>
  text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run)
    } catch {
      // Not UTF-8, so not an encoded string from the list: left as it is.
      return run
    }
  })

/**
 * `text` as written, then with each further round of percent-encoding undone: a URL may encode a
 * "%" again. Every round is searched, as a listed string may itself hold a "%20".
 */
function rounds(text: string): string[] {
  const next = decoded(text)
  return next === text ? [text] : [text, ...rounds(next)]
}

/** The ways a listed string is written: itself and, as a host name, in punycode. */
function pattern(value: string): RegExp {
  const host = domainToASCII(value)
  const forms = host.includes('xn--') ? [value, host] : [value]
  return new RegExp(
    forms
      // A query string may write a space as "+".
      .map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ +]'))
      .join('|'),
    'gi',
  )
}

/** `text` with every listed string replaced, the longest first so no part of one is left. */
export function redact(list: string, text: string): string {
  const entries = listed(list).sort((a, b) => b.value.length - a.value.length)
  const replace = (from: string) =>
    entries.reduce((result, { pattern }) => result.replace(pattern, '[private]'), from)
  // Replace before each round of decoding, or a listed "%20" would be decoded away.
  let result = replace(text)
  for (let next = decoded(result); next !== result; next = decoded(result)) result = replace(next)
  return result
}

/**
 * Where `text` holds a private string: its line, and the string's line in the list. The string
 * itself is never returned, so it can't end up in a log.
 */
export function findPrivate(list: string, text: string): { line: number; entry: number }[] {
  const entries = listed(list)
  return text
    .replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, 'data:')
    .split('\n')
    .flatMap((content, index) => {
      const shown = rounds(content)
      return entries
        .filter(({ pattern }) => shown.some((round) => round.search(pattern) >= 0))
        .map(({ entry }) => ({ line: index + 1, entry }))
    })
}
