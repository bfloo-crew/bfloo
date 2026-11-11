// Which tables a snapshot leaves out and why: bfloo's own namespace, the tables extensions
// created and the migration tools' bookkeeping tables (as of 2026-11-12)

import { BFLOO_NAMESPACE, BOOKKEEPING_TABLES } from './constants.ts';
import type { LeftOutWhy } from './types.ts';

// The tool of each bookkeeping table by name, built once so a table is matched by a lookup, not by
// a pass over the list
const BOOKKEEPING_TOOL_BY_NAME = new Map<string, string>();
for (const { tool, name } of BOOKKEEPING_TABLES) {
  BOOKKEEPING_TOOL_BY_NAME.set(name, tool);
}

/**
 * Says whether a table is left out of a snapshot, and why. The bfloo namespace comes first, then
 * an extension's table, then a migration tool's bookkeeping table (`BOOKKEEPING_TABLES`),
 * matched exactly by name, in any namespace.
 *
 * @param namespace - The name of the table's schema.
 * @param name - The table's name.
 * @param extension - The extension that created the table; null for none.
 * @returns Why it is left out; null for a table that is kept.
 */
export function leftOutWhy(
  namespace: string,
  name: string,
  extension: string | null
): LeftOutWhy | null {
  // 1. Bfloo's own namespace, whatever the table is called
  if (namespace === BFLOO_NAMESPACE) {
    return { why: 'bfloo' };
  }

  // 2. A table an extension created
  if (extension !== null) {
    return { why: 'extension', extension };
  }

  // 3. A bookkeeping table: its name, in whichever namespace it is
  const tool = BOOKKEEPING_TOOL_BY_NAME.get(name);
  return tool === undefined ? null : { why: 'bookkeeping', tool };
}
