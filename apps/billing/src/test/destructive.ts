import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

/*
 * The guard on billing's migrations: one that says DROP or DELETE fails CI until the owner has
 * approved that very file (docs/ops.md, Billing). Run by migrations.test.ts.
 */

/** Lines of `<sha256 of the migration>  <its path from apps/billing>`, as `shasum` writes them. */
export const APPROVALS = 'approved-destructive-migrations.txt'

// Comments, strings and quoted names, matched in one pass, so that a `--` in a string starts no
// comment and a quote in a comment starts no string. A quote that is never closed matches
// nothing, so what follows it is still searched.
const NOT_KEYWORDS =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]/g

// A foreign key with these removes and changes nothing, and drizzle writes the first on every
// one. CASCADE, SET NULL and SET DEFAULT do, so they count.
const HARMLESS_CLAUSE = /\bON\s+DELETE\s+(?:NO\s+ACTION|RESTRICT)\b/gi

/** Blanks out text but keeps its line breaks, so line numbers stay right. */
const blank = (text: string) => text.replace(/[^\n]/g, ' ')

export function destructiveStatements(sql: string) {
  const keywords = sql.replace(NOT_KEYWORDS, blank).replace(HARMLESS_CLAUSE, blank)
  return keywords.split('\n').flatMap((text, index) =>
    [...text.matchAll(/\b(?:DROP|DELETE)\b/gi)].map(([word]) => ({
      line: index + 1,
      word: word.toUpperCase(),
    })),
  )
}

/** One message for each migration under `root` that drops or deletes without an approval. */
export async function unapprovedMigrations(root: string) {
  // No approvals file means nothing is approved.
  const approvals = await readFile(join(root, APPROVALS), 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  })
  const approved = new Set(approvals.split('\n').map((line) => line.trim()))

  const entries = await readdir(join(root, 'migrations'), { recursive: true })
  const problems: string[] = []
  for (const entry of entries.filter((name) => /\.sql$/i.test(name)).sort()) {
    const file = `migrations/${entry}`
    const bytes = await readFile(join(root, file))
    const found = destructiveStatements(bytes.toString('utf8'))
    const approval = `${createHash('sha256').update(bytes).digest('hex')}  ${file}`
    if (found.length === 0 || approved.has(approval)) continue
    const where = found.map(({ line, word }) => `${word} on line ${line}`).join(', ')
    problems.push(
      `${file} (${where}). Only the owner approves it, by adding this line to ${APPROVALS}: ${approval}`,
    )
  }
  return problems
}
