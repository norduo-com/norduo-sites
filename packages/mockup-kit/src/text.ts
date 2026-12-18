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

/** `text` with every listed string replaced, the longest first so no part of one is left. */
export function redact(list: string, text: string): string {
  return listed(list)
    .sort((a, b) => b.value.length - a.value.length)
    .reduce(
      (result, { value }) =>
        result.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[private]'),
      text,
    )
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
    .flatMap((content, index) =>
      entries
        .filter(({ value }) => content.toLowerCase().includes(value))
        .map(({ entry }) => ({ line: index + 1, entry })),
    )
}
