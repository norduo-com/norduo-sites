import is from './is.json'

/** Every sentence the card page, its browser script and the fake card field can show. */
export type TextKey = keyof typeof is

/** `{name}` in a sentence is replaced by the value of that name. */
export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return is[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole))
}

/** The sentences whose key starts with `prefix.`, for the browser script. */
export function textFor(prefix: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(is)
      .filter(([key]) => key.startsWith(`${prefix}.`))
      .map(([key, value]) => [key.slice(prefix.length + 1), value]),
  )
}
