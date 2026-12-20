// What a column whose type the change narrows makes PostgreSQL try again over the converted values
// (as of 2026-12-20), read from the head's snapshot alone, so the line of a count can name it: the
// unique keys, exclusion constraints, validated checks and foreign keys over the column, and the
// indexes whose expression or condition reads it, which the migration can fail on though the rows
// that were only rounded or cut do not fail the conversion itself; and, among the checks and the
// indexes, those whose arithmetic with the column is done in a narrower integer than the column had,
// which can overflow on a value that fits. Pure: nothing here connects, and nothing is counted.

import type { Change, TableName } from '../diff/types.ts';
import { columnsReadBy } from '../lib/node-tree/columns-read.ts';
import { argumentsOf, integerField, nodesTagged } from '../lib/node-tree/find-nodes.ts';
import type { NodeValue, TreeNode } from '../lib/node-tree/types.ts';
import { tableText } from '../review/names.ts';
import { byBytes } from '../snapshot/order.ts';
import { treesByName } from '../snapshot/trees-by-name.ts';
import type {
  IdentityResult,
  Snapshot,
  SnapshotConstraint,
  SnapshotTable,
  StoredTree
} from '../snapshot/types.ts';
import { type TreeReading, trustedTreeOf } from './trusted-tree.ts';
import type { CheckedAgain, ObjectName, Overflow } from './types.ts';

// The schema whose operators, functions and types a count of arithmetic is about: PostgreSQL's own
const BUILT_IN_SCHEMA = 'pg_catalog';

// The integer types an expression can compute in narrower than the column had, as `pg_type` names
// them, narrowest first: `int2` is `smallint` and `int4` is `integer`
type IntegerName = 'int2' | 'int4';

// What each narrower integer type is called in the words of a line
const INTEGER_WORDS: Record<IntegerName, Overflow['type']> = {
  int2: 'smallint',
  int4: 'integer'
};

// The integer types narrower than the type the column had, which only `integer` and `bigint` give:
// an expression whose arithmetic comes out in one of them is a narrower computation than before
const NARROWER_THAN: ReadonlyMap<string, readonly IntegerName[]> = new Map([
  ['integer', ['int2']],
  ['bigint', ['int2', 'int4']]
]);

// The operators whose result can overflow, by name, with how many arguments each takes for it: a
// sum, a difference and a product of two, a negation and an absolute value of one. A division is
// told apart, as only a divisor that is no constant can be -1
const OVERFLOWING_OPERATORS: ReadonlyMap<string, readonly number[]> = new Map([
  ['+', [2]],
  ['-', [1, 2]],
  ['*', [2]],
  ['@', [1]]
]);

// The division operator, which overflows (the lowest value divided by -1) only when its divisor is
// no constant
const DIVISION = '/';

// The one function whose result can overflow: the absolute value of the lowest value of the type
const ABSOLUTE_VALUE = 'abs';

// The tag of a constant, which a divisor that is one cannot be -1 by surprise
const CONSTANT_TAG = 'CONST';

// What a tree holds that is looked for: an operator, or a call of a function
const ARITHMETIC_TAGS: ReadonlySet<string> = new Set(['OPEXPR', 'FUNCEXPR']);

// What is looked at of the head for one column: the snapshot whose identities name the trees' ids,
// and the integer types narrower than the column had
interface Looking {
  head: Snapshot;
  narrower: readonly IntegerName[];
}

// What a stored tree says of the column: whether it may read it, and, when it does arithmetic with
// it in a narrower integer type, the narrowest type that comes out
interface TreeSays {
  reads: boolean;
  overflow: IntegerName | null;
}

// An object found over the column: the table that holds it, its kind and name, and the narrowest
// integer type its arithmetic with the column comes out in, if it overflows
interface Found {
  owner: SnapshotTable;
  kind: 'constraint' | 'index';
  name: string;
  overflow: IntegerName | null;
}

// The table and the partitions below it at any depth: the ALTER of a partitioned table converts
// its partitions too. A table is taken once, whatever the snapshot says
function familyOf(head: Snapshot, root: SnapshotTable): SnapshotTable[] {
  const family = [root];
  const seen = new Set([root.oid]);
  for (const member of family) {
    for (const table of head.tables) {
      if (table.partitionOf?.oid !== member.oid || seen.has(table.oid)) continue;
      seen.add(table.oid);
      family.push(table);
    }
  }
  return family;
}

// The identity an id names in the head's snapshot, when it names a built-in operator, function or
// type of `pg_catalog`, as its name and, for an operator or a function, how it was told
function builtInOf(
  result: IdentityResult | undefined,
  kind: 'operator' | 'function' | 'type'
): string | undefined {
  if (result === undefined || !('identity' in result)) return undefined;
  const { identity } = result;
  if (identity.kind !== kind || !('owner' in identity) || !('schema' in identity.owner)) {
    return undefined;
  }
  return identity.owner.schema === BUILT_IN_SCHEMA ? identity.name : undefined;
}

// Whether a value of a tree reads the column of the table: a variable of its own level, by number
function readsColumn(value: NodeValue, attnum: number): boolean {
  const read = columnsReadBy(value);
  return !('problem' in read) && read.attnums.includes(attnum);
}

// The narrowest integer type a node's arithmetic comes out in, when the node is one that can
// overflow, comes out narrower than the column had, and has an argument that reads the column;
// undefined for any other node
function overflowOfNode(node: TreeNode, attnum: number, looking: Looking): IntegerName | undefined {
  // 1. What the node is: an operator or a function of `pg_catalog`, by its name in the head's
  // identities, and the arguments it was given
  const { names } = looking.head.identities;
  const isOperator = node.tag === 'OPEXPR';
  const called = isOperator
    ? builtInOf(names.operator.get(integerField(node, 'opno') ?? 0), 'operator')
    : builtInOf(names.function.get(integerField(node, 'funcid') ?? 0), 'function');
  const args = argumentsOf(node);
  if (called === undefined) return undefined;

  // 2. Whether its arithmetic is one that can overflow: an operator by its name and its number of
  // arguments (a division only by a divisor that is no constant), a function only `abs`
  const divisor = args[1];
  const divides =
    called === DIVISION &&
    args.length === 2 &&
    !(divisor?.kind === 'node' && divisor.tag === CONSTANT_TAG);
  const overflowing = isOperator
    ? (OVERFLOWING_OPERATORS.get(called)?.includes(args.length) ?? false) || divides
    : called === ABSOLUTE_VALUE && args.length === 1;
  if (!overflowing) return undefined;

  // 3. The type it comes out in: one of the integer types narrower than the column had
  const resultField = isOperator ? 'opresulttype' : 'funcresulttype';
  const result = builtInOf(names.type.get(integerField(node, resultField) ?? 0), 'type');
  const narrower = looking.narrower.find((name) => name === result);
  if (narrower === undefined) return undefined;

  // 4. One of its arguments, at any depth, reads the column
  return args.some((arg) => readsColumn(arg, attnum)) ? narrower : undefined;
}

// What a stored tree says of the column: that it may read it when it cannot be read or trusted (a
// name too many is the honest side), and else whether it reads it, and the narrowest integer type
// any of its arithmetic with the column comes out in. No tree says nothing
function treeSays(
  stored: StoredTree | null,
  reading: TreeReading,
  name: string,
  place: { attnum: number; looking: Looking }
): TreeSays {
  // 1. No tree reads nothing; one that cannot be read or trusted may read the column
  if (stored === null) return { reads: false, overflow: null };
  const trusted = trustedTreeOf(stored, reading, name, place.looking.head);
  if ('problem' in trusted) return { reads: true, overflow: null };
  const read = columnsReadBy(trusted.tree);
  if ('problem' in read) return { reads: true, overflow: null };

  // 2. A tree that reads the column, by number or as the whole row
  const { attnum, looking } = place;
  const reads = read.wholeRow || read.attnums.includes(attnum);
  if (!reads || looking.narrower.length === 0) return { reads, overflow: null };

  // 3. The narrowest type among the nodes that overflow
  const overflows = nodesTagged(trusted.tree, ARITHMETIC_TAGS)
    .map((node) => overflowOfNode(node, attnum, looking))
    .filter((type): type is IntegerName => type !== undefined);
  const narrowest = looking.narrower.find((type) => overflows.includes(type));
  return { reads, overflow: narrowest ?? null };
}

// The narrower of two types that may be none: the one that is narrowest
function narrowerOf(left: IntegerName | null, right: IntegerName | null): IntegerName | null {
  if (left === null || right === null) return left ?? right;
  return left === 'int2' || right === 'int2' ? 'int2' : 'int4';
}

// The constraint of a table that PostgreSQL tries again over the column, or undefined when it does
// not: a check validated and enforced that reads the column; a primary key, unique or exclusion
// constraint whose key holds it or whose expressions or condition read it; a foreign key validated
// and enforced whose own columns hold it
function constraintFound(
  member: SnapshotTable,
  constraint: SnapshotConstraint,
  place: { attnum: number; looking: Looking }
): Found | undefined {
  const { attnum } = place;
  const found = (overflow: IntegerName | null): Found => ({
    owner: member,
    kind: 'constraint',
    name: constraint.name,
    overflow
  });
  const trees = treesByName(member).constraints.get(constraint.name);

  // 1. A check, only while PostgreSQL checks it: its tree is the whole of what it reads
  if (constraint.kind === 'check') {
    if (!constraint.validated || !constraint.enforced) return undefined;
    if (trees === undefined || trees.check === null) return found(null);
    const says = treeSays(trees.check, 'check', constraint.name, place);
    return says.reads ? found(says.overflow) : undefined;
  }

  // 2. A foreign key, only while PostgreSQL checks it, by its own columns
  if (constraint.kind === 'foreign-key') {
    const held = constraint.validated && constraint.enforced && constraint.columns.includes(attnum);
    return held ? found(null) : undefined;
  }

  // 3. A key: its columns, or the expressions and the condition of the index behind it
  const backing = trees?.backing ?? null;
  const expressions = treeSays(backing?.expressions ?? null, 'expression', constraint.name, place);
  const condition = treeSays(backing?.predicate ?? null, 'condition', constraint.name, place);
  const unread = backing === null && constraint.columns.includes(0);
  const reads =
    constraint.columns.includes(attnum) || expressions.reads || condition.reads || unread;
  return reads ? found(narrowerOf(expressions.overflow, condition.overflow)) : undefined;
}

// The indexes of a table that PostgreSQL tries again over the column, each with the narrowest
// integer type its arithmetic with the column comes out in: any index whose expression or
// condition reads the column, and a unique index whose key holds it; a plain index over the column
// alone, and a column that is only `INCLUDE`d, cannot fail
function indexesFound(member: SnapshotTable, place: { attnum: number; looking: Looking }): Found[] {
  const trees = treesByName(member).indexes;
  return member.indexes.flatMap((index) => {
    // 1. Its expressions and its condition, each as the tree says it; a stored text with no tree
    // read is one that may read the column
    const held = trees.get(index.name);
    const stored = index.expressionsStored !== null || index.predicateStored !== null;
    const missing = held === undefined && stored;
    const expressions = treeSays(held?.expressions ?? null, 'expression', index.name, place);
    const condition = treeSays(held?.predicate ?? null, 'condition', index.name, place);

    // 2. Named when any of them reads the column, or its unique key holds it
    const keyed = index.unique && index.columns.includes(place.attnum);
    if (!missing && !expressions.reads && !condition.reads && !keyed) return [];
    const overflow = narrowerOf(expressions.overflow, condition.overflow);
    return [{ owner: member, kind: 'index' as const, name: index.name, overflow }];
  });
}

// The foreign keys of any table of the head that point at the column of the table, by its number,
// while PostgreSQL checks them
function pointingAt(head: Snapshot, member: SnapshotTable, attnum: number): Found[] {
  return head.tables.flatMap((owner) =>
    owner.constraints
      .filter(
        (constraint) =>
          constraint.kind === 'foreign-key' &&
          constraint.validated &&
          constraint.enforced &&
          constraint.references?.tableOid === member.oid &&
          constraint.references.columns.includes(attnum)
      )
      .map((constraint) => ({
        owner,
        kind: 'constraint' as const,
        name: constraint.name,
        overflow: null
      }))
  );
}

// A partition's check that its parent holds too, under the same name and definition: the one
// PostgreSQL gave it, which is named once, by the parent
function isReceived(
  constraint: SnapshotConstraint,
  member: SnapshotTable,
  family: readonly SnapshotTable[]
): boolean {
  if (constraint.kind !== 'check' || member.partitionOf === null) return false;
  const parent = family.find(({ oid }) => oid === member.partitionOf?.oid);
  return (
    parent?.constraints.some(
      (held) =>
        held.kind === 'check' &&
        held.name === constraint.name &&
        held.definition === constraint.definition
    ) ?? false
  );
}

// What an object is by, for a set: its table's schema and name, its kind and its name
function objectKey(table: TableName, kind: Found['kind'], name: string): string {
  return JSON.stringify([table.namespace, table.name, kind, name]);
}

// Whether a changed constraint is only what the conversion itself made of it (as of 2026-12-20): a
// check the diff marks `retyped`, which PostgreSQL re-wrote for the new type, or one whose only
// difference is its printed form (`definition`), as when a column it uses is renamed in the same
// change; the migration did not edit it, so the conversion tries it again like any other. The diff
// cannot tell that from an edit that only the printed form shows (NULLS NOT DISTINCT, an exclusion's
// operators), which is named here too: a name too many, and its own finding is told as well
function isRewrittenByConversion(change: Extract<Change, { type: 'constraint-changed' }>): boolean {
  return change.retyped === true || change.fields.join() === 'definition';
}

// The objects the change adds, validates, enforces or replaces, which have a finding and a line of
// their own, by `objectKey` under the head's names: a constraint added or changed, an index added or
// changed. One made again as the same rule (`constraint-made-again`) is not one of them, nor is a
// constraint the conversion only re-wrote (`isRewrittenByConversion`)
function leftOutBy(changes: readonly Change[]): Set<string> {
  const left = new Set<string>();
  for (const change of changes) {
    if (change.type === 'constraint-added') {
      left.add(objectKey(change.table, 'constraint', change.constraint.name));
    } else if (change.type === 'constraint-changed' && !isRewrittenByConversion(change)) {
      left.add(objectKey(change.table, 'constraint', change.after.name));
    } else if (change.type === 'index-added') {
      left.add(objectKey(change.table, 'index', change.index.name));
    } else if (change.type === 'index-changed') {
      left.add(objectKey(change.table, 'index', change.after.name));
    }
  }
  return left;
}

/**
 * Lists what PostgreSQL tries again when it converts a column to a narrower type, and what of it
 * does arithmetic in a narrower integer than the column had (as of 2026-12-20), by the head's
 * snapshot, so the line of a count of the rows that do not fit can name them. A rounded or a cut
 * value is still a value that every unique key, exclusion constraint, validated check and foreign
 * key over the column is checked over again, and that every index expression and condition that
 * reads it is computed over again, so the migration can fail on it though the conversion did not.
 *
 * **Tried again** (`again`): a primary key, unique constraint or exclusion constraint, and a unique
 * index, whose key holds the column or whose expressions or condition read it (a whole-row
 * reference reads it); any other index whose expressions or condition read it; a check that reads
 * it, validated and enforced; a foreign key validated and enforced whose own columns hold it, and
 * one of any table of the snapshot that points at the column. Never named: a plain index over the
 * column alone, a column that is only `INCLUDE`d, a check or a foreign key that is NOT VALID or NOT
 * ENFORCED, and what the same change adds, validates, enforces or replaces (the diff's
 * `constraint-added`, `constraint-changed`, `index-added` and `index-changed`, by the head's names:
 * `ALTER COLUMN TYPE` gives what it rebuilds new oids, so a `constraint-made-again` is no such
 * change, nor is a `constraint-changed` marked `retyped`, a check PostgreSQL re-wrote for the new
 * type, or one whose only difference is its printed form). A tree that cannot be read or trusted
 * may read the column, so it is named, and never among the overflows.
 *
 * **Overflows**: among those, a check validated and enforced, an index and a key's index whose
 * stored tree has an operator of `pg_catalog` (`+`, `-` and `*` of two arguments, `-` and `@` of one,
 * `/` by a divisor that is no constant) or a call of `pg_catalog.abs`, found by its name in the
 * head's identities, whose result is `smallint` or `integer` and narrower than the type the column
 * had (`integer` before gives `smallint`, `bigint` before gives both, any other type gives none),
 * and one of whose arguments, at any depth, reads the column. Each object is told once, by the
 * narrowest type any of its arithmetic comes out in.
 *
 * The table's partitions are looked at too, at any depth, as the ALTER converts them: an object a
 * partition declares for itself, the column found in it by name. A check a partition received from
 * its parent, under the same name and definition, is named once, by the parent. A table that only
 * inherits from it (`INHERITS`) is converted too, but a snapshot holds no such link, so what it
 * declares for itself is not named.
 *
 * @param input - What to look at.
 * @param input.head - The snapshot of the database the head's migrations make, which holds the
 * objects and their stored trees.
 * @param input.changes - The diff's changes, which tell what the same change adds or replaces.
 * @param input.table - The table of the finding, by the head's name.
 * @param input.column - The column of the finding, by the head's name.
 * @param input.before - The type the column had, as `format_type` writes it.
 * @returns The objects tried again, each once, and those that can overflow, each sorted by the
 * table that holds it and then by name; an object of the table or of one of its partitions has no
 * table in its name, a foreign key of another table has. Empty for a table or a column the head
 * lacks.
 */
export function checkedAgainOf(input: {
  head: Snapshot;
  changes: readonly Change[];
  table: TableName;
  column: string;
  before: string;
}): CheckedAgain {
  // 1. The table in the head, and the partitions below it, which the conversion reaches too
  const { head } = input;
  const root = head.tables.find(
    ({ namespace, name }) => namespace === input.table.namespace && name === input.table.name
  );
  if (root === undefined) return { again: [], overflows: [] };
  const family = familyOf(head, root);
  const looking: Looking = { head, narrower: NARROWER_THAN.get(input.before) ?? [] };

  // 2. What each table of the family holds over its column, found by name, as its number may differ
  const found: Found[] = [];
  for (const member of family) {
    const attnum = member.columns.find(({ name }) => name === input.column)?.attnum;
    if (attnum === undefined) continue;
    const place = { attnum, looking };
    for (const constraint of member.constraints) {
      if (isReceived(constraint, member, family)) continue;
      const one = constraintFound(member, constraint, place);
      if (one !== undefined) found.push(one);
    }
    found.push(...indexesFound(member, place), ...pointingAt(head, member, attnum));
  }

  // 3. Each object once, but for what the same change adds or replaces
  const left = leftOutBy(input.changes);
  const once = new Map<string, Found>();
  for (const one of found) {
    const key = objectKey(one.owner, one.kind, one.name);
    if (!left.has(key) && !once.has(key)) once.set(key, one);
  }

  // 4. Sorted by the table and the name, each named as a line names it: alone when it belongs to the
  // table or one of its partitions
  const own = new Set(family.map(({ oid }) => oid));
  const sorted = [...once.values()].toSorted(
    (a, b) =>
      byBytes(a.owner.namespace, b.owner.namespace) ||
      byBytes(a.owner.name, b.owner.name) ||
      byBytes(a.name, b.name)
  );
  const nameOf = ({ owner, name }: Found): ObjectName => ({
    name,
    table: own.has(owner.oid) ? null : tableText(owner)
  });
  return {
    again: sorted.map(nameOf),
    overflows: sorted.flatMap((one) =>
      one.overflow === null ? [] : [{ name: nameOf(one), type: INTEGER_WORDS[one.overflow] }]
    )
  };
}
