// The shapes of the dangers a project accepts: the codes that can be accepted, and an entry of
// `bfloo/accepted-dangers.yaml` once it is checked

import type { FindingCode } from '../findings/types.ts';

/**
 * The finding codes that are dangers, the only ones a file can accept. `constants.ts` holds the
 * keys each one takes, and a spec holds this list to the severities of `findings/severity.ts`.
 */
export type DangerCode = Extract<
  FindingCode,
  | 'table-dropped'
  | 'column-dropped'
  | 'column-replaced'
  | 'not-null-added'
  | 'type-changed'
  | 'type-changed-unknown'
  | 'enum-label-removed'
>;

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
   * `column` for a column dropped. Every value is text, compared exactly as written.
   */
  keys: Readonly<Record<string, string>>;
  /** Why it is safe: text that is not only spaces, as written. */
  reason: string;
  /** The line the entry starts on in the file, from 1: where a person finds it. */
  line: number;
}
