// Which columns a stored expression reads, as a snapshot holds it, so two expressions are told to
// read the same columns even when a retyped column changed their types

// The tag of the node that reads a column
const VARIABLE_TAG = 'VAR';

// The one of that node's `fields` that holds the column's number
const ATTRIBUTE_FIELD = 'varattno';

// Whether a value is an object with keys, which is how a stored expression's nodes are written
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The attribute numbers the variables of a stored expression's string read, ascending and each once;
// `null` when the string is not one `reviewFormOf` wrote (a tree that could not be read is kept as
// PostgreSQL's own text)
function columnsOf(stored: string): number[] | null {
  // 1. The string as the walk wrote it
  let root: unknown;
  try {
    root = JSON.parse(stored);
  } catch {
    return null;
  }

  // 2. Every variable of the tree, each value visited once
  const attnums = new Set<number>();
  const pending: unknown[] = [root];
  for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
    if (Array.isArray(value)) {
      pending.push(...value);
    } else if (isRecord(value)) {
      const fields = value['tag'] === VARIABLE_TAG ? value['fields'] : undefined;
      const attnum = isRecord(fields) ? fields[ATTRIBUTE_FIELD] : undefined;
      if (typeof attnum === 'number') attnums.add(attnum);
      pending.push(...Object.values(value));
    }
  }
  return [...attnums].sort((a, b) => a - b);
}

/**
 * Says whether two stored expressions of one database read the same columns: an index's
 * expressions or its `WHERE` condition, as its snapshot holds them. Only the columns count, not
 * the types or functions around them, so an index made again for a retyped column is the same
 * where it reads the same columns.
 *
 * @param before - The earlier stored form; `null` for none.
 * @param after - The later stored form; `null` for none.
 * @returns True when both are none, or both read the same columns; a form whose columns cannot be
 * read is the same only when it is equal to the other.
 */
export function sameColumnsRead(before: string | null, after: string | null): boolean {
  // 1. One that is none is the same only as another that is none
  if (before === null || after === null) return before === after;

  // 2. Both read, by the columns they read
  const old = columnsOf(before);
  const now = columnsOf(after);
  if (old === null || now === null) return before === after;
  return old.length === now.length && old.every((attnum, at) => attnum === now[at]);
}
