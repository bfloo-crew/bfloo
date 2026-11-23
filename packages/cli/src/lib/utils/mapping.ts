// Telling a mapping from the other values a file read as YAML or JSON can hold

/**
 * Tells whether a value read from a file is a mapping: an object, neither a list nor `null`. The
 * rules that look into a file's value as it was read, before any schema has judged it, ask this
 * before they look for a key.
 *
 * @param value - The value, of any kind.
 * @returns `true` for a mapping, which narrows it to one; `false` for a list, text, a number, a
 * switch, `null` or nothing.
 */
export function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
