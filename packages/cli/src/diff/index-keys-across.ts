// The one rule that tells whether two indexes keep the same keys in two databases: the index of a
// table, and the index behind a primary key, a unique or an exclusion constraint, which PostgreSQL
// stores alike; and a partitioned table's key, which it stores as an index's keys are (as of
// 2026-12-10)

import type { IndexKeys } from '../snapshot/types.ts';
import { sameNumbers } from './numbers.ts';
import {
  type AcrossTables,
  differsAs,
  sameColumnNamesAcross,
  sameIdentitiesAcross,
  sameStoredAcross,
  type Shape,
  type Told,
  unreadable
} from './same-across.ts';
import { sameStrings } from './strings.ts';
import type { UnreadablePart } from './types.ts';

/**
 * What one index is compared by across two databases (as of 2026-12-10), and what a partitioned
 * table's key is compared as: its strategy for the method, its columns, and no `INCLUDE` column,
 * option or condition (`samePartitionKeyAcross`).
 */
export interface KeyedIndex {
  /** The access method's name (`btree`, `gist`, or one an extension adds). */
  method: string;
  /** The key columns' numbers (`indkey`), 0 for the slot of an expression. */
  columns: number[];
  /** The `INCLUDE` columns' numbers. */
  includes: number[];
  /** Whether it counts nulls as equal (`indnullsnotdistinct`). */
  nullsNotDistinct: boolean;
  /** Its storage options (`WITH (fillfactor=70)`), sorted; `null` for none. */
  options: string[] | null;
  /** What it stores for each key column, with its expressions and its condition. */
  keys: IndexKeys;
}

// Whether two lists of lists of texts are the same, in order, as the options of each key column's
// operator class are: each column's sorted by the read, so a list is compared as it is
function sameOptionLists(a: string[][], b: string[][]): boolean {
  return a.length === b.length && a.every((own, at) => sameStrings(own, b[at] ?? null));
}

/**
 * Whether two indexes keep the same keys in two databases (as of 2026-12-10): the access method,
 * the columns by name (an expression's slot by its place), the operator classes and the collations
 * by identity, the key options (descending, nulls first), the options of the operator classes
 * (such as `siglen=64`) and the storage options (`fillfactor=70`) as values, `NULLS NOT DISTINCT`,
 * the `INCLUDE` columns by name, and the expressions and the condition by their stored trees
 * (`sameStoredAcross`), so another id or another schema for one object is no difference, and one
 * name for two objects is.
 *
 * The cheap parts are told first and the first that differs ends the comparison: only what is
 * compared is read, so a trees' problem never hides behind a difference that already tells the
 * answer. A side with no entry, or one that cannot be read, is a problem, never a guess; the
 * earlier side's is said first.
 *
 * What differs is named (as of 2026-12-10): an operator class or a collation that differs by its
 * identity, an expression or a condition by the leaves of its tree, and any other part (the method,
 * the options, the columns, the `INCLUDE` list) by the `shape`. When the plain values of an index
 * differ and the operator classes do too, the classes are named, as they say more than the method
 * does; a partition key's strategy is told by the shape, whatever its classes are.
 *
 * A partitioned table's key is told by the same rule (`samePartitionKeyAcross`): its strategy as
 * the method, its columns and expressions, operator classes and collations as an index's, and
 * nothing of the other parts, which it holds none of.
 *
 * @param part - What the index is, for the problem's words: `index`, `constraint` for the index
 * behind one, or `partition key` for a partitioned table's key.
 * @param name - The name of what holds the index: the index's or the constraint's; `null` for a
 * partition key, which the table holds.
 * @param sides - The index in each snapshot; `undefined` where a snapshot holds no entry for it.
 * @param sides.before - The index in the earlier snapshot.
 * @param sides.after - The index in the later snapshot.
 * @param tables - The table in each snapshot with its snapshot.
 * @param shape - The whole definition of what holds the index (`shapeAcross`), made when the index
 * differs: it tells a part no leaf can be named for (the method, the options, the columns), and
 * its `part` is the one every item is under.
 * @returns Whether they are the same, and what differs; or the problem of the side that could not
 * be read.
 */
export function sameKeysAcross(
  part: Extract<UnreadablePart, 'index' | 'constraint' | 'partition key'>,
  name: string | null,
  sides: { before: KeyedIndex | undefined; after: KeyedIndex | undefined },
  tables: AcrossTables,
  shape: Shape
): Told {
  // 1. A snapshot that holds no entry for the index, the earlier one said first
  const { before, after } = sides;
  if (before === undefined) {
    return unreadable(
      'before',
      part,
      tables.before.table,
      name,
      'the snapshot holds no entry for it'
    );
  }
  if (after === undefined) {
    return unreadable(
      'after',
      part,
      tables.after.table,
      name,
      'the snapshot holds no entry for it'
    );
  }

  // 2. The plain values: the method, the nulls, the storage options, the key options and the
  // operator class options
  if (
    before.method !== after.method ||
    before.nullsNotDistinct !== after.nullsNotDistinct ||
    !sameStrings(before.options, after.options) ||
    !sameNumbers(before.keys.keyOptions, after.keys.keyOptions) ||
    !sameOptionLists(before.keys.classOptions, after.keys.classOptions)
  ) {
    // A partition key's strategy is the whole of what it says: its classes follow from it
    if (part === 'partition key') return differsAs(shape);

    // The operator classes tell what differs better than the method does (a `gin` index against a
    // `gist` one of the same extension names the class of each): they are looked at first, and a
    // problem with them, or classes that are the same, leave the part's shape
    const classes = sameIdentitiesAcross(
      part,
      name,
      'operator-class',
      { before: before.keys.operatorClasses, after: after.keys.operatorClasses },
      tables,
      shape
    );
    return 'problem' in classes || classes.same ? differsAs(shape) : classes;
  }

  // 3. The columns the key and the INCLUDE list cover, by name
  const columns = sameColumnNamesAcross(
    part,
    name,
    { before: before.columns, after: after.columns },
    tables,
    false,
    shape
  );
  if ('problem' in columns || !columns.same) return columns;
  const includes = sameColumnNamesAcross(
    part,
    name,
    { before: before.includes, after: after.includes },
    tables,
    false,
    shape
  );
  if ('problem' in includes || !includes.same) return includes;

  // 4. The operator classes and the collations, by identity
  const classes = sameIdentitiesAcross(
    part,
    name,
    'operator-class',
    { before: before.keys.operatorClasses, after: after.keys.operatorClasses },
    tables,
    shape
  );
  if ('problem' in classes || !classes.same) return classes;
  const collations = sameIdentitiesAcross(
    part,
    name,
    'collation',
    { before: before.keys.collations, after: after.keys.collations },
    tables,
    shape
  );
  if ('problem' in collations || !collations.same) return collations;

  // 5. The expressions and the condition, by their stored trees
  const expressions = sameStoredAcross(
    part,
    name,
    { before: before.keys.expressions, after: after.keys.expressions },
    tables,
    shape
  );
  if ('problem' in expressions || !expressions.same) return expressions;
  return sameStoredAcross(
    part,
    name,
    { before: before.keys.predicate, after: after.keys.predicate },
    tables,
    shape
  );
}
