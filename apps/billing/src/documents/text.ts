import is from './is.json'

/** Every sentence of the receipt email and the invoice PDF. */
export type TextKey = keyof typeof is

/** `{name}` in a sentence is replaced by the value of that name. */
export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return is[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole))
}
