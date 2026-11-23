// The shapes of the dangers a project accepts: the keys an entry names an object by, and an entry
// of `bfloo/accepted-dangers.yaml` once it is checked (the codes that can be accepted are
// `DangerCode`, of `findings/types.ts`, read from the table of every finding)

import type { DangerCode } from '../findings/types.ts';

/**
 * The keys an entry names the object a danger is about by: the object's `schema` and its `table`,
 * `column`, `enum` type or `label`, and for a type change the types it goes `from` and `to`.
 * `DANGER_KEYS` (`constants.ts`) says which each danger takes.
 */
export type EntryKey = 'schema' | 'table' | 'column' | 'from' | 'to' | 'enum' | 'label';

/**
 * Every key an entry can have: the {@link EntryKey}s and `code`, `database` and `reason`.
 * `KEY_TEXT` (`constants.ts`) has words for each.
 */
export type EntryField = EntryKey | 'code' | 'database' | 'reason';

/** One danger the file accepts, as it was read and checked. */
export interface AcceptedDanger {
  /** The danger's code. */
  code: DangerCode;
  /**
   * The database it applies to, by its name in the config; left out: every database. Matched
   * exactly as written.
   */
  database?: string;
  /**
   * What the danger is about, by the keys its code takes (`DANGER_KEYS`): `schema`, `table` and
   * `column` for a column dropped. Every value is text, compared exactly as written. Typed by
   * `string` keys, as a file's entry is read before its code is known.
   */
  keys: Readonly<Record<string, string>>;
  /** Why it is safe: text that is not only spaces, as written. */
  reason: string;
  /** The line the entry starts on in the file, from 1: where a person finds it. */
  line: number;
}
