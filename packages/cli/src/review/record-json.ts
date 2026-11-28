// The review and gate records as the JSON document `--json` prints and `--record` writes: the same
// data with every key in snake_case (the TypeScript fields stay camelCase), made once, here, at the
// edge where a record leaves the program

import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
import type { GateRecord, ReviewRecord } from './types.ts';

// A name's lowercase letter or digit followed by a capital: where `snakeCase` puts an underscore
const WORD_BOUNDARY = /([a-z0-9])([A-Z])/g;

/**
 * Writes a camelCase name in snake_case: an underscore goes between a lowercase letter or digit
 * and a capital after it, then every letter is lowercase (`formatVersion` is `format_version`,
 * `typeOid` is `type_oid`, `IPv6` is `ipv6`). A name with no capital is returned as it is.
 *
 * @param name - The name, such as a field of a record.
 * @returns The name in snake_case.
 */
export function snakeCase(name: string): string {
  return name.replace(WORD_BOUNDARY, '$1_$2').toLowerCase();
}

/**
 * Copies a value with the key of every object, at any depth, written in snake_case. Values are
 * never touched: strings, numbers, booleans and null stay as they are, an array keeps its items in
 * order, and a string that names a field (`'onUpdate'` in a change's `fields`) stays as written
 * (`recordJson` converts those few values itself, by path).
 *
 * It converts EVERY object it meets, so it is for objects whose keys are names the code gave. An
 * object keyed by something a person wrote, such as a column called `userId`, must never be
 * given to it. As of 2026-11-19, by reading the types, the only open-keyed objects of a record
 * are `FindingFacts`, whose keys are literals in the findings rules, and `counts`, keyed by
 * severity.
 *
 * @param value - Plain data: what `JSON.stringify` takes.
 * @returns The copy.
 * @throws {Error} When two keys of one object become the same key (`fooBar` and `foo_bar`): that
 * is a bug in the record's types, and one of the two values would be lost.
 */
export function snakeKeys(value: unknown): unknown {
  // 1. An array keeps its items, each converted
  if (Array.isArray(value)) return value.map(snakeKeys);

  // 2. Anything but an object is a value, and stays as it is
  if (typeof value !== 'object' || value === null) return value;

  // 3. An object: each key renamed, its value converted, no two keys alike
  const converted = new Map<string, unknown>();
  for (const [key, inner] of Object.entries(value)) {
    const renamed = snakeCase(key);
    if (converted.has(renamed)) {
      throw new Error(`The keys of one object are both '${renamed}' in snake_case.`);
    }
    converted.set(renamed, snakeKeys(inner));
  }
  return Object.fromEntries(converted);
}

// A change with the field names it lists as values written as the keys are: a constraint's or an
// index's `fields` (`['onDelete']` is `['on_delete']`). Any other change is returned as it is;
// a column-changed change names its fields as keys, which `snakeKeys` converts
function changeNamed(change: Change): unknown {
  if (change.type === 'constraint-changed' || change.type === 'index-changed') {
    return { ...change, fields: change.fields.map(snakeCase) };
  }
  return change;
}

// A finding with its changes and its `facts.fields` (a comma list such as `'onDelete,validated'`,
// made by the constraint and index rules) written as the keys are; its other facts stay as they are
function findingNamed(finding: Finding): unknown {
  const { fields } = finding.facts;
  const facts =
    typeof fields === 'string'
      ? { ...finding.facts, fields: fields.split(',').map(snakeCase).join(',') }
      : finding.facts;
  return { ...finding, changes: finding.changes.map(changeNamed), facts };
}

// A record with every value that names a record field written in snake_case, in the changes
// wherever they are (the record's, a gate's drift, a finding's) and the findings' facts
function fieldNamesNamed(record: ReviewRecord | GateRecord): unknown {
  const named = {
    ...record,
    changes: record.changes.map(changeNamed),
    findings: record.findings.map(findingNamed)
  };
  if ('drift' in record) {
    return { ...named, drift: record.drift.map(changeNamed) };
  }
  return named;
}

/**
 * The JSON document of a review or gate record: its data with every key in snake_case
 * (`formatVersion` is `format_version`, a column's `notNull` is `not_null`), at every depth, and
 * the values that name one of those keys written the same way, so a reader can look one up in
 * the document: a constraint's or an index's change `fields` (`['onDelete']` is `['on_delete']`),
 * in the changes, a gate's drift and a finding's changes, and a finding's `facts.fields`
 * (`'onDelete,validated'` is `'on_delete,validated'`). No other value is touched: a reference's
 * `kind` is a value written in snake_case already (`foreign_key`), and its names are the
 * database's, never converted (as of 2026-11-28). The comment and the terminal text are built from
 * the record itself, so they are not touched by it. Every object in a record has keys the code
 * named (`counts` has the severities and `accepted`, a finding's `facts` the names the finding
 * rules give, its `accepted` `by`, `match` and `entry`, the entry's `new` and its `from`), so all
 * of them are converted, none skipped.
 *
 * @param record - The review record or the gate record.
 * @returns The document, plain data to give to `JSON.stringify`.
 */
export function recordJson(record: ReviewRecord | GateRecord): unknown {
  return snakeKeys(fieldNamesNamed(record));
}

/**
 * The text `--record` writes and the JSON of a record: `recordJson`'s document, indented by two
 * spaces, with a newline at the end.
 *
 * @param record - The review record or the gate record.
 * @returns The text of the file.
 */
export function recordText(record: ReviewRecord | GateRecord): string {
  return `${JSON.stringify(recordJson(record), null, 2)}\n`;
}
