// The clauses that tell how a thing on the target differs from what the deployed commit makes, for
// the tree's row of the gate's drift (`drift-parts.ts`: plain text and the environment's name), as
// the marks and the target's name given show them

import type {
  ColumnChanged,
  ConstraintChanged,
  IndexChanged,
  PartitionAttached,
  PartitionBoundChanged,
  PartitionDetached,
  PartitionKeyChanged
} from '../diff/types.ts';
import { constraintState, STORED_CHANGE, storedCauses } from '../review/constraint-words.ts';
import type { Marks } from '../review/finding-marks.ts';
import { expressionNoun } from './change-words.ts';

// The fields of a constraint that are flags, told in words of their own: PostgreSQL prints a flag in
// the definition (NOT VALID, NOT ENFORCED, DEFERRABLE, INITIALLY DEFERRED), so it moves with the
// flag (NOT ENFORCED as of 2026-11-25)
const CONSTRAINT_FLAGS = new Set(['deferrable', 'deferred', 'enforced', 'validated']);

// The fields of an index that are flags, told like a constraint's
const INDEX_FLAGS = new Set(['valid']);

// A field that can be absent, told on the target and as expected: `default x on production, none
// expected`, `no default on production, x expected`, or both values when they differ. The expected
// value is the base's, the target's value is the one the target holds
function optionalClause(
  noun: string,
  expected: string | null,
  held: string | null,
  target: string,
  marks: Marks
): string {
  if (expected === null) return `${noun} ${marks.text(held ?? '')} on ${target}, none expected`;
  if (held === null) return `no ${noun} on ${target}, ${marks.text(expected)} expected`;
  return `${noun} ${marks.text(held)} on ${target}, ${marks.text(expected)} expected`;
}

/**
 * The clauses of a column that differs, one per differing field, in the fields' order. The
 * change's `before` is what the base makes (expected) and its `after` what the target holds.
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
  // Each differing field, in the order a column's keys are written
  if (fields.type !== undefined) {
    const { before, after } = fields.type;
    parts.push(`type ${marks.text(after)} on ${target}, ${marks.text(before)} expected`);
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
    parts.push(optionalClause('default', before, after, target, marks));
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
    parts.push(optionalClause(noun, before, after, target, marks));
  }
  // A column that is generated on both sides and holds its value the other way
  if (kinds !== undefined && kinds.before !== null && kinds.after !== null) {
    parts.push(`generation ${kinds.after} on ${target}, ${kinds.before} expected`);
  }
  if (fields.collation !== undefined) {
    const { before, after } = fields.collation;
    parts.push(optionalClause('collation', before, after, target, marks));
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
 * Tells how a constraint on the target differs from the one the base makes: the definition on the
 * target and as expected where it differs and a field that is no flag differs, and each flag that
 * differs, in the way it stands on the target. With nothing printed to show, the cause of each
 * stored field that differs, or the bare words.
 *
 * @param change - The change, from the base's constraint (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The clauses joined by semicolons.
 */
export function constraintClauses(change: ConstraintChanged, target: string, marks: Marks): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !CONSTRAINT_FLAGS.has(field))
    ? definitionClause(before.definition, after.definition, target, marks)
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
 * Tells how an index on the target differs from the one the base makes: the definition on the
 * target and as expected where it differs and a field that is no flag differs, and its validity as
 * it stands on the target.
 *
 * @param change - The change, from the base's index (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How a definition is shown: in a code span, or as text.
 * @returns The clauses joined by semicolons, or that its stored form differs.
 */
export function indexClauses(change: IndexChanged, target: string, marks: Marks): string {
  const { before, after } = change;
  const parts = change.fields.some((field) => !INDEX_FLAGS.has(field))
    ? definitionClause(before.definition, after.definition, target, marks)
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
 * other clauses do, without the `differs:` its row begins with.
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
 * Tells how a partition on the target covers other bounds than the base's.
 *
 * @param change - The change, from the base's bounds (`before`) to the target's (`after`).
 * @param target - What the target is called: the environment's name, such as `production`.
 * @param marks - How the parent and the bounds are shown: in a code span, or as text.
 * @returns The clause, such as `a partition of events with bounds FOR VALUES ... on production,
 * FOR VALUES ... expected`.
 */
export function boundClause(change: PartitionBoundChanged, target: string, marks: Marks): string {
  const { before, after } = change.bound;
  return `a partition of ${marks.table(change.parent)} with bounds ${marks.definition(after)} on ${target}, ${marks.definition(before)} expected`;
}
