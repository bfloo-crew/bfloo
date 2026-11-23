// What a danger finding says about itself in the keys an entry of `bfloo/accepted-dangers.yaml`
// names it by: the one place a finding's namespace, table, column, enum type, label and types are
// turned into the entry's values, for matching a finding to an entry and for writing the entry

import type { Finding } from '../findings/types.ts';
import { DANGER_KEYS } from './constants.ts';
import type { DangerCode } from './types.ts';

/** A danger finding as the file names it: its code and the value of each key its code takes. */
export interface DangerKeys {
  /** The danger's code. */
  code: DangerCode;
  /** The value of each key of {@link DANGER_KEYS} for the code, as the finding has it. */
  keys: Readonly<Record<string, string>>;
}

/**
 * Whether a text is the code of a danger an entry can name.
 *
 * @param code - A finding's code.
 * @returns `true` for the seven codes of {@link DANGER_KEYS}.
 */
export function isDangerCode(code: string): code is DangerCode {
  return Object.hasOwn(DANGER_KEYS, code);
}

// A fact of a finding as text; `undefined` for a fact the finding lacks or that is not text
function factText(finding: Finding, name: string): string | undefined {
  const fact = finding.facts[name];
  return typeof fact === 'string' ? fact : undefined;
}

// The value of each key of a code, from the finding: a table finding's place and column, a type
// change's types as the facts hold them, an enum finding's type and label. A key the finding has
// no value for is left out, so such a finding is named by no entry
function valuesOf(finding: Finding): Record<string, string | undefined> {
  // 1. An enum type's finding: the type's namespace and name, and the label removed
  if ('enumType' in finding) {
    return {
      schema: finding.enumType.namespace,
      enum: finding.enumType.name,
      label: factText(finding, 'label')
    };
  }

  // 2. A finding about a table: its namespace and name (its earlier for a table dropped, as the
  // finding names it), its column and, for a type change, the types before and after
  return {
    schema: finding.table.namespace,
    table: finding.table.name,
    ...('column' in finding && finding.column !== null ? { column: finding.column } : {}),
    from: factText(finding, 'before'),
    to: factText(finding, 'after')
  };
}

/**
 * The keys a danger finding is named by in the file: its code and, for each key the code takes
 * (`DANGER_KEYS`), the value the finding has. Never the finding's changes or any id, which a
 * pull request's replay makes anew each run.
 *
 * @param finding - Any finding.
 * @returns The code and its keys; `undefined` for a finding that is not a danger the file can
 * name: another code, a danger's severity apart (a type change that is only a warning is not a
 * danger), or a finding that lacks a value for one of its keys.
 */
export function dangerKeysOf(finding: Finding): DangerKeys | undefined {
  // 1. Only a danger, of a code the file can name
  const { code } = finding;
  if (finding.severity !== 'danger' || !isDangerCode(code)) {
    return undefined;
  }

  // 2. Each key the code takes, with the finding's value; one it lacks makes the finding unnamed
  const values = valuesOf(finding);
  const keys: Record<string, string> = {};
  for (const key of DANGER_KEYS[code]) {
    const value = values[key];
    if (value === undefined) {
      return undefined;
    }
    keys[key] = value;
  }
  return { code, keys };
}
