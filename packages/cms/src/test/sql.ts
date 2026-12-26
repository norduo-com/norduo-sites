/** The statements of one migration file, as drizzle-kit separates them. */
export function sqlStatements(sql: string): string[] {
  return sql
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean)
}
