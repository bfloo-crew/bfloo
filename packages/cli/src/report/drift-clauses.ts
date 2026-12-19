// The clauses that tell how a thing on the target differs from what the deployed commit makes, for
// the tree's row of the gate's drift (`drift-parts.ts`: plain text and the environment's name), as
// the marks and the target's name given show them

import { typeWords } from '../diff/type-words.ts';
import type {
  ColumnChanged,
  ConstraintChanged,
  Difference,
  DifferenceKind,
  IndexChanged,
  PartitionAttached,
  PartitionBoundChanged,
  PartitionDetached,
  PartitionKeyChanged
} from '../diff/types.ts';
import { sqlOnOneLine } from '../lib/sql-on-one-line.ts';
import { constraintState, STORED_CHANGE, storedCauses } from '../review/constraint-words.ts';
import type { Marks } from '../review/finding-marks.ts';
import { expressionNoun } from './change-words.ts';

// The fields of a constraint that are flags, told in words of their own: PostgreSQL prints a flag in
// the definition (NOT VALID, NOT ENFORCED, DEFERRABLE, INITIALLY DEFERRED), so it moves with the
// flag (NOT ENFORCED as of 2026-11-25)
const CONSTRAINT_FLAGS = new Set(['deferrable', 'deferred', 'enforced', 'validated']);

// The fields of an index that are flags, told like a constraint's
const INDEX_FLAGS = new Set(['valid']);

// The words that begin the clause of each kind of difference but `shape` and `uses`, which have
// clauses of their own (as of 2026-12-11), as the table of `differenceClause`'s doc lists them
const KIND_WORDS: Readonly<Record<Exclude<DifferenceKind, 'shape' | 'uses'>, string>> = {
  calls: 'calls',
  operator: 'operator',
  type: 'type',
  collation: 'collation',
  operator_class: 'operator class',
  relation: 'references',
  column: 'column',
  constant: 'the constant'
};

// Whether two printed definitions read alike as they are shown: on one line, they are one text
function alike(first: string, second: string): boolean {
  return sqlOnOneLine(first) === sqlOnOneLine(second);
}

// The owner of a function a `uses` expects, from its `before` (`similarity(text, text) of pg_trgm`):
// the words after the last ` of `, in the possessive for an extension and for PostgreSQL
// (`pg_trgm's`), as they are for a person's own schema (`your own (public)`)
function expectedOwner(owner: string): string {
  return owner.startsWith('your own (') ? owner : `${owner}'s`;
}

// A `uses` told as the target's function with its owner, then whose it is expected to be. Both
// sides say the function (`similarity(text, text) of your own (public)`); the expected side is then
// only its owner. A `before` that does not say the same function as `after` is told whole
function usesClause(difference: Difference, target: string, marks: Marks): string {
  const { before, after } = difference;
  const at = before.lastIndexOf(' of ');
  const same = at >= 0 && after.startsWith(`${before.slice(0, at)} of `);
  const expected = same ? expectedOwner(before.slice(at + ' of '.length)) : before;
  return `uses ${marks.text(after)} on ${target}, ${marks.text(expected)} expected`;
}

/**
 * Tells one difference between the target and what the base makes as a clause (as of 2026-12-11):
 * the part's noun first, then what the target holds, `on <target>`, and what is expected. The
 * difference's `before` is what the base makes (expected) and its `after` what the target holds.
 *
 * | Kind             | The clause                                                                       |
 * | ---------------- | -------------------------------------------------------------------------------- |
 * | `calls`          | `calls extensions.norm(text) on production, public.norm(text) expected`          |
 * | `uses`           | `uses similarity(text, text) of your own (public) on production, pg_trgm's expected` (the expected side is the owner of `before` in the possessive: `pg_trgm's`, `PostgreSQL's`, `your own (public)`; `before` whole when it names another function) |
 * | `operator`       | `operator public.=(text, text) on production, =(text, text) expected`            |
 * | `type`           | `type bigint on production, integer expected`                                    |
 * | `collation`      | `collation public.de on production, "C" expected`                                |
 * | `operator_class` | `operator class gist_trgm_ops (gist) on production, gin_trgm_ops (gin) expected` |
 * | `relation`       | `references app.owners on production, public.owners expected`                    |
 * | `column`         | `column b on production, a expected`                                             |
 * | `constant`       | `the constant 0.4 on production, 0.3 expected`                                   |
 * | `shape`          | `definition <the target's> on production, <the base's> expected`, each shown as a definition; where the two print alike, `definition <it> on both, stored differently` |
 *
 * @param difference - The difference, from the base's side (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the sides are shown: in a code span, or as text; a `shape` as a definition.
 * @returns The clause, with no closing stop.
 */
export function differenceClause(difference: Difference, target: string, marks: Marks): string {
  const { kind, before, after } = difference;
  if (kind === 'shape') {
    // Definitions that read alike say so once: the stored trees differ, which no text shows
    if (alike(before, after)) {
      return `definition ${marks.definition(after)} on both, stored differently`;
    }
    return `definition ${marks.definition(after)} on ${target}, ${marks.definition(before)} expected`;
  }
  if (kind === 'uses') return usesClause(difference, target, marks);
  return `${KIND_WORDS[kind]} ${marks.text(after)} on ${target}, ${marks.text(before)} expected`;
}

// A column's tree items told under the noun of their part: a `shape` item as today's clause of the
// part's field (its printed values, `none` for a side without one), any other as the noun then
// the difference's words
function treeClauses(
  noun: string,
  items: readonly Difference[],
  printed: { before: string | null; after: string | null },
  target: string,
  marks: Marks
): string[] {
  return items.map((item) =>
    item.kind === 'shape'
      ? optionalClause(noun, printed.before, printed.after, target, marks)
      : `${noun} ${differenceClause(item, target, marks)}`
  );
}

// A field that can be absent, told on the target and as expected: `default x on production, none
// expected`, `no default on production, x expected`, or both values when they differ; alike on
// both sides: said once (`default x on both, stored differently`). The expected value is the
// base's, the target's value is the one the target holds; each is shown as the marks show a
// printed value. A field that is none on both sides is no change, so it is never told
function optionalClause(
  noun: string,
  expected: string | null,
  held: string | null,
  target: string,
  marks: Marks
): string {
  // 1. Alike on both sides, as shown: said once
  if (expected !== null && held !== null && alike(expected, held)) {
    return `${noun} ${marks.printed(held)} on both, stored differently`;
  }
  // 2. Only one side has a value, or both have another
  if (expected === null) return `${noun} ${marks.printed(held ?? '')} on ${target}, none expected`;
  if (held === null) return `no ${noun} on ${target}, ${marks.printed(expected)} expected`;
  return `${noun} ${marks.printed(held)} on ${target}, ${marks.printed(expected)} expected`;
}

// A column's collation, told on the target and as expected. Where a column names one it is a
// field that can be absent (`optionalClause`); two columns of one type that follow different
// collations of it print none, and the difference across two databases holds the words
// (`"C" (its type's)`), told under the noun
function collationClauses(
  collation: { before: string | null; after: string | null },
  differences: readonly Difference[],
  target: string,
  marks: Marks
): string[] {
  const { before, after } = collation;
  if (before !== null || after !== null) {
    return [optionalClause('collation', before, after, target, marks)];
  }
  return differences
    .filter(({ part }) => part === 'collation')
    .map(
      (item) =>
        `collation ${marks.text(item.after)} on ${target}, ${marks.text(item.before)} expected`
    );
}

/**
 * The clauses of a column that differs, one per differing field, in the fields' order. The
 * change's `before` is what the base makes (expected) and its `after` what the target holds. A
 * default or an expression whose trees differ gets one clause for each difference named across
 * two databases (`differenceClause` under the noun `default` or `expression`), a `shape` one told
 * as the field's printed values.
 *
 * @param change - The column's change, from the base's column (`before`) to the target's
 * (`after`); its differing fields are told.
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How a type, a default or a collation is shown: in a code span, or as text.
 * @returns The clauses, such as `nullable on production, NOT NULL expected`.
 */
export function columnClauses(change: ColumnChanged, target: string, marks: Marks): string[] {
  const { fields } = change;
  const parts: string[] = [];
  // What differs in the default's and the generation expression's trees, across two databases:
  // the change's items of each part
  const named = change.differences ?? [];
  const defaultItems = named.filter(({ part }) => part === 'default');
  const generatedItems = named.filter(({ part }) => part === 'generated');
  // Each differing field, in the order a column's keys are written
  if (fields.type !== undefined) {
    const { before, after } = fields.type;
    const held = typeWords(after, change.typeOver?.after ?? null, marks.text);
    const expected = typeWords(before, change.typeOver?.before ?? null, marks.text);
    parts.push(`type ${held} on ${target}, ${expected} expected`);
  }
  if (fields.notNull !== undefined) {
    // A NOT NULL the target holds NOT VALID is told so: it checks no row already there
    const held = change.notNullNotValid === true ? 'NOT NULL (NOT VALID)' : 'NOT NULL';
    parts.push(
      fields.notNull.after
        ? `${held} on ${target}, nullable expected`
        : `nullable on ${target}, NOT NULL expected`
    );
  }
  if (fields.notNullValidated !== undefined) {
    parts.push(
      fields.notNullValidated.after
        ? `NOT NULL validated on ${target}, NOT VALID expected`
        : `NOT NULL (NOT VALID) on ${target}, validated expected`
    );
  }
  if (fields.default !== undefined) {
    const { before, after } = fields.default;
    parts.push(
      ...(defaultItems.length > 0
        ? treeClauses('default', defaultItems, { before, after }, target, marks)
        : [optionalClause('default', before, after, target, marks)])
    );
  }
  if (fields.identity !== undefined) {
    const { before, after } = fields.identity;
    parts.push(optionalClause('identity', before, after, target, marks));
  }
  const kinds = fields.generatedKind;
  if (fields.generated !== undefined) {
    const { before, after } = fields.generated;
    // An expression the target lacks or alone holds names how it is held; one that differs does not
    const noun = before === null || after === null ? expressionNoun(kinds) : 'expression';
    parts.push(
      ...(generatedItems.length > 0
        ? treeClauses(noun, generatedItems, { before, after }, target, marks)
        : [optionalClause(noun, before, after, target, marks)])
    );
  }
  // A column that is generated on both sides and holds its value the other way
  if (kinds !== undefined && kinds.before !== null && kinds.after !== null) {
    parts.push(`generation ${kinds.after} on ${target}, ${kinds.before} expected`);
  }
  if (fields.collation !== undefined) {
    parts.push(...collationClauses(fields.collation, named, target, marks));
  }
  return parts;
}

// A definition on the target and as expected, told only when it differs
function definitionClause(expected: string, held: string, target: string, marks: Marks): string[] {
  if (expected === held) return [];
  return [
    `definition ${marks.definition(held)} on ${target}, ${marks.definition(expected)} expected`
  ];
}

/**
 * Tells how a constraint on the target differs from the one the base makes: where a field that is
 * no flag differs, each difference named across two databases (`differenceClause`, as of
 * 2026-12-10) or, with none named, the definition on the target and as expected where it differs;
 * and each flag that differs, in the way it stands on the target. With nothing printed to show,
 * the cause of each stored field that differs, or the bare words.
 *
 * @param change - The change, from the base's constraint (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The clauses joined by semicolons.
 */
export function constraintClauses(change: ConstraintChanged, target: string, marks: Marks): string {
  const { before, after } = change;
  // What differs in it: across two databases, each difference named; within one, the definition
  // where it differs
  const parts = change.fields.some((field) => !CONSTRAINT_FLAGS.has(field))
    ? (change.differences?.map((item) => differenceClause(item, target, marks)) ??
      definitionClause(before.definition, after.definition, target, marks))
    : [];
  // Each flag that differs, in the order a constraint is written
  if (change.fields.includes('deferrable')) {
    parts.push(
      after.deferrable
        ? `deferrable on ${target}, not deferrable expected`
        : `not deferrable on ${target}, deferrable expected`
    );
  }
  if (change.fields.includes('deferred')) {
    parts.push(
      after.deferred
        ? `initially deferred on ${target}, initially immediate expected`
        : `initially immediate on ${target}, initially deferred expected`
    );
  }
  // Whether it checks rows: one state per side (`constraintState`), as the target holds it and as
  // expected; a move between the enforced states is told by `validated`, never both
  if (change.fields.includes('enforced')) {
    parts.push(`${constraintState(after)} on ${target}, ${constraintState(before)} expected`);
  }
  if (change.fields.includes('validated')) {
    parts.push(
      after.validated
        ? `validated on ${target}, NOT VALID expected`
        : `NOT VALID on ${target}, validated expected`
    );
  }
  // With nothing printed to show, the cause of each stored field that differs
  if (parts.length === 0) parts.push(...storedCauses(change.fields));
  return parts.length > 0 ? parts.join('; ') : STORED_CHANGE;
}

/**
 * Tells how an index on the target differs from the one the base makes: where a field that is no
 * flag differs, each difference named across two databases (`differenceClause`) or, with none
 * named, the definition on the target and as expected where it differs; and its validity as it
 * stands on the target.
 *
 * @param change - The change, from the base's index (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The clauses joined by semicolons, or that its stored form differs.
 */
export function indexClauses(change: IndexChanged, target: string, marks: Marks): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !INDEX_FLAGS.has(field))
    ? (change.differences?.map((item) => differenceClause(item, target, marks)) ??
      definitionClause(before.definition, after.definition, target, marks))
    : [];
  if (change.fields.includes('valid')) {
    parts.push(
      after.valid ? `valid on ${target}, INVALID expected` : `INVALID on ${target}, valid expected`
    );
  }
  return parts.length > 0 ? parts.join('; ') : STORED_CHANGE;
}

/**
 * Tells how a partitioned table on the target is split by another key than the base's, as the
 * other clauses do, without the `differs:` its row begins with. Keys that print alike (the same
 * columns of another type) say the key once, `on both`, and then each difference named
 * (`differenceClause`).
 *
 * @param change - The change, from the base's key (`before`) to the target's (`after`), each as
 * PostgreSQL prints it.
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the keys are shown: in a code span, or as text.
 * @returns The clause, such as `split by LIST (region) on production, RANGE (created_at)
 * expected`.
 */
export function keyClause(change: PartitionKeyChanged, target: string, marks: Marks): string {
  const { before, after } = change.partitionKey;
  // Keys that print alike differ in what they refer to: the key on both sides, then each
  // difference named (as of 2026-12-10)
  if (before === after && change.differences !== undefined) {
    const named = change.differences.map((item) => differenceClause(item, target, marks));
    return `split by ${marks.definition(after)} on both, ${named.join('; ')}`;
  }
  return `split by ${marks.definition(after)} on ${target}, ${marks.definition(before)} expected`;
}

/**
 * Tells how a table that is a partition on the target differs from the plain table the base
 * makes of it.
 *
 * @param change - The change, from the base to the target.
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the parent and the bounds are shown: in a code span, or as text.
 * @returns The clause, such as `a partition of events FOR VALUES ... on production, not a
 * partition expected`.
 */
export function attachedClause(change: PartitionAttached, target: string, marks: Marks): string {
  return `a partition of ${marks.table(change.parent)} ${marks.definition(change.bound)} on ${target}, not a partition expected`;
}

/**
 * Tells how a table that is no partition on the target differs from the partition the base makes
 * of it.
 *
 * @param change - The change, from the base to the target.
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the parent is shown: in a code span, or as text.
 * @returns The clause, such as `not a partition on production, a partition of events expected`.
 */
export function detachedClause(change: PartitionDetached, target: string, marks: Marks): string {
  return `not a partition on ${target}, a partition of ${marks.table(change.parent)} expected`;
}

/**
 * Tells how a partition on the target covers other bounds than the base's. Bounds that print alike
 * (a value of another enum type of one name) say the bounds once, `on both`, and then each
 * difference named (`differenceClause`).
 *
 * @param change - The change, from the base's bounds (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the parent and the bounds are shown: in a code span, or as text.
 * @returns The clause, such as `a partition of events with bounds FOR VALUES ... on production,
 * FOR VALUES ... expected`.
 */
export function boundClause(change: PartitionBoundChanged, target: string, marks: Marks): string {
  const { before, after } = change.bound;
  const parent = `a partition of ${marks.table(change.parent)} with bounds ${marks.definition(after)}`;
  // Bounds that print alike differ in what they refer to: the bounds on both sides, then each
  // difference named (as of 2026-12-10)
  if (before === after && change.differences !== undefined) {
    const named = change.differences.map((item) => differenceClause(item, target, marks));
    return `${parent} on both, ${named.join('; ')}`;
  }
  return `${parent} on ${target}, ${marks.definition(before)} expected`;
}
