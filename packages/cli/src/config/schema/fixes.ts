// The text that puts a problem of the schema right, kept by its message: a message is written with
// its fix where the rule is, and the reader of the config finds the fix by the message alone

// The text to write that puts a message right, by the message (`fixFor`)
const FIXES = new Map<string, readonly string[]>();

/**
 * Registers the text that puts a message right, and gives the message back to write in the rule.
 * One message has one fix: a second, different fix for the same words is a mistake in the schema,
 * refused as it loads.
 *
 * @param message - The message, as a rule gives it.
 * @param fix - The lines to write in the file, a line each.
 * @returns The message, as given.
 * @throws {Error} When the message already has another fix.
 */
export function withFix(message: string, fix: readonly string[]): string {
  // The same words with another fix: two rules disagree, a mistake in the schema
  const registered = FIXES.get(message);
  if (registered !== undefined && registered.join('\n') !== fix.join('\n')) {
    throw new Error(`Two fixes for one message: ${message}`);
  }

  // Kept, so the reader finds the fix by the message alone
  FIXES.set(message, fix);
  return message;
}

/**
 * The text to write that puts a problem right, for a message the schema gives.
 *
 * @param message - The message of one of the schema's issues.
 * @returns The lines to write, or `undefined` when the message says it all.
 */
export function fixFor(message: string): readonly string[] | undefined {
  return FIXES.get(message);
}
