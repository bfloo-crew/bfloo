// What the target's rows are asked: one question for each finding a count can settle, under the
// names the target has. Pure: nothing here connects (as of 2026-12-10). A unique key the change
// adds asks for its duplicates, read through the head's snapshot, over columns, expressions and a
// condition alike (as of 2026-12-11). A column or a table the change drops asks what the drop
// loses, under the name the finding gives it, never walked back through a rename of a column or
// of a table's name (as of 2026-12-12). A check the change adds, validates or enforces asks for the
// rows that break it, read through the head's snapshot as a key is (as of 2026-12-12). A foreign key
// the change adds, validates or enforces asks for the rows whose key matches no referenced row,
// under the names of both its tables, walked back as a column's are (as of 2026-12-12). A check,
// a foreign key or a unique key the change replaces by a validated, enforced rule asks what an added
// one does (as of 2026-12-12). A label the change removes from an enum type asks for the rows that
// still hold it in the columns the migration converts, read through the head's snapshot (as of
// 2026-12-18). A type the change makes narrower asks for the rows whose value the new type does
// not fit, under the column's name in the target, with the keys, checks, foreign keys and indexes
// PostgreSQL tries again over the converted values, read from the head, and, for an identity
// column, whether its sequence is to be read too (as of 2026-12-20)

import { asName, say, type Words } from '@bfloo/words';

import type { Change, ColumnAdded, ColumnChanged, TableName } from '../diff/types.ts';
import { type Narrowing, narrowingOfFacts } from '../findings/type-changes.ts';
import type { Finding, TableFinding } from '../findings/types.ts';
import { columnsReadBy } from '../lib/node-tree/columns-read.ts';
import type { NodeValue } from '../lib/node-tree/types.ts';
import { quoteIdent } from '../lib/sql-names.ts';
import { tableText } from '../review/names.ts';
import { treesByName } from '../snapshot/trees-by-name.ts';
import type {
  ConstraintReference,
  ConstraintTrees,
  Identities,
  IndexKeys,
  NamedIdentity,
  PrintedEquality,
  PrintedKeys,
  PrintedReference,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotTable
} from '../snapshot/types.ts';
import { checkedAgainOf } from './checked-again.ts';
import { mayBeSent } from './printed-text.ts';
import { tableKey } from './table-name.ts';
import { type TreeReading, trustedTreeOf } from './trusted-tree.ts';
import type {
  CheckQuestion,
  DropQuestion,
  DuplicateQuestion,
  ForeignKeyEquality,
  ForeignKeyQuestion,
  ForeignKeyTarget,
  KeyColumn,
  KeySource,
  LabelColumn,
  LabelQuestion,
  NestedLabelColumn,
  RowQuestion,
  SequenceRange,
  Unasked
} from './types.ts';

// A column as one key: its table's key and its own name
function columnKey(table: TableName, column: string): string {
  return JSON.stringify([table.namespace, table.name, column]);
}

// How the change names what the target has under other names, as the diff tells it (every name it
// holds is the later snapshot's unless said): the target's names for the tables the change renamed
// or moved, by the later name; the later names of the tables the change adds, which the target has
// none of; the target's names for the columns the change renamed, by the table's later name and
// the column's; the columns the change adds, even under the name of one it drops or renames; and
// the columns whose values the change rewrites (as of 2026-12-11), by the table's later name and the
// column's later name, each with what the change rewrites of it: its `type`, or else its
// `generation expression` (as of 2026-12-12), which the words of a count not made say; and (as of
// 2026-12-18) the target's names for the enum types the change renamed or moved, by the later name
// (keyed as the tables are)
interface Renames {
  tables: Map<string, TableName>;
  enums: Map<string, TableName>;
  added: Set<string>;
  columns: Map<string, string>;
  newColumns: Set<string>;
  rewritten: Map<string, 'type' | 'generation expression'>;
}

// A partition the change takes out of its partitioned table (as of 2026-12-12), by the names the
// target has: the partition and the partitioned table it is a partition of. The change either
// detaches it (`partition-detached`, which names it by its later name) or drops it as a table
// (`table-removed` with a `parent`, by its earlier name)
interface Detach {
  partition: TableName;
  parent: TableName;
}

// What every question is asked with: the renames, the names of each table's columns in the
// database the deployed commit's migrations make (by the table's key), the head's snapshot, which
// holds the keys the change adds, and (as of 2026-12-12) the partitions of each table in that
// database (by the table's key) with the ones the change detaches and the ones it drops as tables,
// and (as of 2026-12-20) the changes themselves, which tell what the change adds or replaces
interface Asking {
  renames: Renames;
  held: ReadonlyMap<string, Set<string>>;
  head: Snapshot;
  changes: readonly Change[];
  partitions: ReadonlyMap<string, TableName[]>;
  detaches: readonly Detach[];
  removals: readonly Detach[];
}

// The renames and additions among the changes: a table renamed or moved is told by its two names,
// a column renamed by its table's later name and its two, a column added or one whose type or
// generation expression changes by its table's later name and its own. A column dropped and added
// again under its name is told by its addition, as the diff matches columns by attnum
function renamesOf(changes: readonly Change[]): Renames {
  const renames: Renames = {
    tables: new Map(),
    enums: new Map(),
    added: new Set(),
    columns: new Map(),
    newColumns: new Set(),
    rewritten: new Map()
  };
  for (const change of changes) {
    if (change.type === 'table-renamed' || change.type === 'table-moved') {
      renames.tables.set(tableKey(change.after), change.before);
    } else if (change.type === 'enum-renamed' || change.type === 'enum-moved') {
      // One change tells a type renamed and moved at once, so no chain is walked
      renames.enums.set(tableKey(change.after), change.before);
    } else if (change.type === 'table-added') {
      renames.added.add(tableKey(change.table));
    } else if (change.type === 'column-renamed') {
      renames.columns.set(columnKey(change.table, change.after), change.before);
    } else if (change.type === 'column-added') {
      renames.newColumns.add(columnKey(change.table, change.column.name));
    } else if (
      change.type === 'column-changed' &&
      (change.fields.type !== undefined || change.fields.generated !== undefined)
    ) {
      // A new type is told before a new generation expression, when the change gives both
      const what = change.fields.type === undefined ? 'generation expression' : 'type';
      renames.rewritten.set(columnKey(change.table, change.column.name), what);
    }
  }
  return renames;
}

// Whether a finding is about a column that is NOT NULL because of what it computes: a generated
// column, whose rows are counted by the expression, which another piece does. The finding says so
// by its expression, and the change by the generation it holds (a finding of a column NOT NULL
// validated has no expression fact)
function isGenerated(finding: TableFinding, change: ColumnAdded | ColumnChanged): boolean {
  if (typeof finding.facts.expression === 'string') return true;
  return change.type === 'column-changed' && change.generation !== undefined;
}

// The change of a finding that gives the column, in the form a count reads it: the column kept with
// its fields changed, or the column added
function columnChangeOf(finding: TableFinding): ColumnAdded | ColumnChanged | undefined {
  return finding.changes.find(
    (change): change is ColumnAdded | ColumnChanged =>
      change.type === 'column-added' || change.type === 'column-changed'
  );
}

// The table a finding names, by the name the target has (the earlier name of one renamed or
// moved), with the target's full name when it differs and its columns in the deployed commit's
// database; undefined for a table the change adds, which the target does not have at all, and for
// any the deployed commit's database lacks
function targetTableOf(
  table: TableName,
  { renames, held }: Asking
): { table: TableName; moved: string | null; columns: Set<string> } | undefined {
  const later = tableKey(table);
  if (renames.added.has(later)) return undefined;
  const moved = renames.tables.get(later);
  const target = moved ?? table;
  const columns = held.get(tableKey(target));
  if (columns === undefined) return undefined;
  const name = moved === undefined ? null : `${target.namespace}.${target.name}`;
  return { table: target, moved: name, columns };
}

// The question of a NOT NULL finding, or undefined when the finding is none such a count settles,
// or what it names the target does not have
function nullQuestionOf(finding: Finding, place: number, asking: Asking): RowQuestion | undefined {
  // 1. Only a NOT NULL added or validated, and one that a column's change gives: the NULLs of a
  // column kept, or the rows of a table a column is added to
  if (finding.code !== 'not-null-added' && finding.code !== 'not-null-validated') return undefined;
  const change = columnChangeOf(finding);
  if (finding.column === null || change === undefined) return undefined;

  // 2. A generated column is told by what it computes, which a NOT NULL count does not follow yet:
  // it is not counted (as of 2026-12-11)
  if (isGenerated(finding, change)) return undefined;

  // 3. The table by the name the target has
  const target = targetTableOf(finding.table, asking);
  if (target === undefined) return undefined;
  const { table, moved } = target;

  // 4. A column added is counted as the table's rows, as every row would hold NULL in it
  if (change.type === 'column-added') {
    if (finding.code !== 'not-null-added') return undefined;
    return {
      finding: place,
      table,
      column: null,
      counted: 'all',
      dropped: false,
      nameInTarget: moved
    };
  }

  // 5. A column kept is counted by the name the target has, which is the earlier one when the
  // change renames it; one the target lacks is not counted
  const renamed = asking.renames.columns.get(columnKey(finding.table, finding.column));
  const column = renamed ?? finding.column;
  if (!target.columns.has(column)) return undefined;
  return {
    finding: place,
    table,
    column,
    counted: 'null',
    nameInTarget:
      moved === null && renamed === undefined ? null : `${table.namespace}.${table.name}.${column}`
  };
}

// The range the sequence of a column has to stay in for its type to change (as of 2026-12-20), or
// null when the sequence is not to be read: the column is an identity column in the deployed
// commit's snapshot and in the head's, and the pair is an integer type made a narrower one. The
// identity is the head's column's, and the change's `identity` field says what it was before when
// it moved. One the same change removes is not read (the gate cannot see whether it goes before the
// type change or after), one it adds has a new sequence, and a change between `always` and `by
// default` is read. A `serial` column is no identity column: PostgreSQL leaves its sequence alone
function sequenceRangeOf(
  finding: TableFinding,
  change: ColumnChanged,
  narrowing: Narrowing,
  { head }: Asking
): SequenceRange | null {
  // 1. Only a pair of integer types: a numeric made an integer rounds, and no identity column is one
  if (narrowing.kind !== 'range' || narrowing.rounds) return null;

  // 2. The identity the head's column has, unless the change says what it became
  const table = head.tables.find(
    ({ namespace, name }) => namespace === finding.table.namespace && name === finding.table.name
  );
  const column = table?.columns.find(({ name }) => name === finding.column);
  const { identity } = change.fields;
  const after = identity === undefined ? column?.identity : identity.after;

  // 3. The identity it had before, which is the same when the change leaves the field alone; one
  // side with none is an identity added or removed
  const before = identity === undefined ? after : identity.before;
  if (before === null || before === undefined || after === null || after === undefined) return null;
  return { min: narrowing.min, max: narrowing.max };
}

// The question of a `type-changed` finding whose pair narrows, or undefined when the finding is
// none such a count settles, or what it names the target does not have
function notFittingQuestionOf(
  finding: Finding,
  place: number,
  asking: Asking
): RowQuestion | undefined {
  // 1. Only a type change, of a column the change keeps, whose pair of types is known to narrow
  // (as of 2026-12-20); `type-changed-unknown` has no pair to test
  if (finding.code !== 'type-changed') return undefined;
  const change = columnChangeOf(finding);
  if (finding.column === null || change === undefined || change.type !== 'column-changed') {
    return undefined;
  }
  const narrowing = narrowingOfFacts(finding.facts);
  if (narrowing === null) return undefined;

  // 2. A virtual generated column stores nothing, so its ALTER fails on no row; a stored one is
  // counted, unless the same change gives it another generation expression, as the values it
  // stores are then not the ones the migration converts. The count tests the stored value, while
  // the ALTER of a stored column computes its expression again and converts that result: the two
  // differ only for a result whose unrounded value falls on the other side of a bound from the
  // stored one (as of 2026-12-20)
  if (finding.facts.virtual === true) return undefined;
  if (change.fields.generated !== undefined || change.fields.generatedKind !== undefined) {
    return undefined;
  }

  // 3. The table by the name the target has
  const target = targetTableOf(finding.table, asking);
  if (target === undefined) return undefined;
  const { table, moved } = target;

  // 4. The column by the name the target has, which is the earlier one when the change renames
  // it; one the target lacks is not counted
  const renamed = asking.renames.columns.get(columnKey(finding.table, finding.column));
  const column = renamed ?? finding.column;
  if (!target.columns.has(column)) return undefined;

  // 5. The range the column's sequence has to stay in, when it is an identity column and the pair
  // is an integer type made a narrower one (as of 2026-12-20)
  const sequence = sequenceRangeOf(finding, change, narrowing, asking);

  // 6. What PostgreSQL tries again over the converted values, read from the head by the head's
  // names, which the line of the count names and never counts (as of 2026-12-20). A finding with no
  // type before (every `type-changed` finding has one) gives `''`, which `checkedAgainOf` reads as
  // a type with no narrower integer: its keys and checks are named, and no overflow
  const { before } = finding.facts;
  const checkedAgain = checkedAgainOf({
    head: asking.head,
    changes: asking.changes,
    table: finding.table,
    column: finding.column,
    before: typeof before === 'string' ? before : ''
  });
  return {
    finding: place,
    table,
    column,
    counted: 'not_fitting',
    narrowing,
    sequence,
    checkedAgain,
    nameInTarget:
      moved === null && renamed === undefined ? null : `${table.namespace}.${table.name}.${column}`
  };
}

// The partitions of each table in the deployed commit's database, by the table's key: each table
// listed under its direct parent
function partitionsByParent(deployed: Snapshot): Map<string, TableName[]> {
  const partitions = new Map<string, TableName[]>();
  for (const { namespace, name, partitionOf } of deployed.tables) {
    if (partitionOf === null) continue;
    const parent = tableKey(partitionOf);
    partitions.set(parent, [...(partitions.get(parent) ?? []), { namespace, name }]);
  }
  return partitions;
}

// The partitions the changes detach, by the names the target has: a partition is named by its later
// name, which the change may rename, and the parent by its earlier
function detachesOf(changes: readonly Change[], renames: Renames): Detach[] {
  return changes.flatMap((change) => {
    if (change.type !== 'partition-detached') return [];
    const partition = renames.tables.get(tableKey(change.table)) ?? change.table;
    return [{ partition, parent: change.parent }];
  });
}

// The partitions the change drops as tables of their own (`table-removed` with a `parent`), by their
// names in the deployed commit's database (as of 2026-12-12)
function removalsOf(changes: readonly Change[]): Detach[] {
  return changes.flatMap((change) =>
    change.type === 'table-removed' && change.parent !== undefined
      ? [{ partition: change.table, parent: change.parent }]
      : []
  );
}

// The partitions among some that leave a table's count, taken from the table or from one of its
// partitions, at any depth, by the names the target has (as of 2026-12-12)
function leftOutUnder(
  table: TableName,
  { partitions }: Asking,
  leaving: readonly Detach[]
): TableName[] {
  // 1. The table and every partition below it, in the deployed commit's database
  const tree = new Set([tableKey(table)]);
  for (const key of tree) {
    for (const partition of partitions.get(key) ?? []) tree.add(tableKey(partition));
  }

  // 2. Those whose parent is one of them
  return leaving
    .filter(({ parent }) => tree.has(tableKey(parent)))
    .map(({ partition }) => partition);
}

// The question of a finding about a table or a column the change drops, or undefined when the
// finding is none such, the column was virtual (it stores nothing), or what it names the deployed
// commit's database does not have. The table of a dropped table is named as the removal names it,
// never walked back through a rename: a table renamed into its name is another table. The column
// of a dropped column keeps its name, never looked up in the renames of columns: a column renamed
// into its name is another column; only its table is walked back (as of 2026-12-12)
function dropQuestionOf(finding: Finding, place: number, asking: Asking): DropQuestion | undefined {
  // 1. A table dropped, under the name the deployed commit's database has
  if (finding.code === 'table-dropped') {
    const { table } = finding;
    if (!asking.held.has(tableKey(table))) return undefined;
    // The partitions the change detaches first survive the drop; those it drops as tables go with
    // it and are in the sum, with no question of their own: their findings are folded into the
    // table's (`foldPartitions`, as of 2026-12-18)
    const detached = leftOutUnder(table, asking, asking.detaches);
    return {
      finding: place,
      table,
      column: null,
      counted: 'all',
      dropped: true,
      nameInTarget: null,
      detached
    };
  }

  // 2. Only a column dropped, or dropped and added again, that stored data: a virtual one stores none
  if (finding.code !== 'column-dropped' && finding.code !== 'column-replaced') return undefined;
  if (finding.column === null || finding.facts.virtual === true) return undefined;

  // 3. Its table by the name the target has, and the column by its own name, which the table must
  // have in the deployed commit's database
  const target = targetTableOf(finding.table, asking);
  if (target === undefined || !target.columns.has(finding.column)) return undefined;
  const { table, moved } = target;

  // 4. The partitions the count leaves out: those the change detaches first, which keep the column,
  // and those it drops as tables, which lose their rows to their own drop, told by the finding of
  // that drop: the table's, when it is dropped too, else their own (as of 2026-12-18)
  const leaving = [...asking.detaches, ...asking.removals];
  return {
    finding: place,
    table,
    column: finding.column,
    counted: 'value',
    nameInTarget: moved === null ? null : `${table.namespace}.${table.name}.${finding.column}`,
    detached: leftOutUnder(table, asking, leaving)
  };
}

// What an index keeps of its keys and condition, stored and as printed (`IndexTrees`,
// `BackingIndexTrees`)
type HeadKeys = IndexKeys & { printed: PrintedKeys };

// What the head's snapshot holds of a unique key a finding names: its key places by attnum (0 for
// an expression), whether it counts NULLs as equal, and what its index keeps of its keys and
// condition (`null` when its trees are not there)
interface HeadKey {
  name: string;
  attnums: number[];
  nullsNotDistinct: boolean;
  keys: HeadKeys | null;
}

// A unique key a finding is about: what holds it (an index, or a constraint), its name and its table
// by the later name
interface NamedKey {
  of: 'index' | 'constraint';
  name: string;
  table: TableName;
}

// Whether a finding is a constraint whose rule the change replaces by one that is validated and
// enforced (as of 2026-12-12), which checks every row as an added constraint does. A rule replaced
// by one that is NOT VALID or NOT ENFORCED checks no row, and its facts say so (`validated` and
// `enforced` of the new rule, which every kind holds as booleans)
function isReplacedChecked(finding: Finding): boolean {
  const { code, facts } = finding;
  return code === 'constraint-replaced' && facts.validated === true && facts.enforced === true;
}

// The unique key a finding is about: a unique index added, or a unique key or primary key added or
// replaced as a constraint (`USING INDEX` and deferrable ones too; never an exclusion constraint,
// nor a replaced rule that is NOT VALID or NOT ENFORCED); undefined for a finding about another
// thing, whatever index or constraint it names
function uniqueKeyOf(finding: Finding): NamedKey | undefined {
  if (finding.code === 'unique-index-added' && 'index' in finding) {
    return { of: 'index', name: finding.index, table: finding.table };
  }
  const { kind } = finding.facts;
  const asked = finding.code === 'constraint-added' || isReplacedChecked(finding);
  if (!asked || !('constraint' in finding)) return undefined;
  if (kind !== 'unique' && kind !== 'primary-key') return undefined;
  return { of: 'constraint', name: finding.constraint, table: finding.table };
}

// The unique key as the head's table holds it, by its name; undefined for one the table lacks
function headKeyOf(key: NamedKey, table: SnapshotTable): HeadKey | undefined {
  // 1. A unique index, its key from its row and its key columns' classes from its trees
  const trees = treesByName(table);
  if (key.of === 'index') {
    const index = table.indexes.find(({ name }) => name === key.name);
    if (index === undefined) return undefined;
    return {
      name: index.name,
      attnums: index.columns,
      nullsNotDistinct: index.nullsNotDistinct,
      keys: trees.indexes.get(index.name) ?? null
    };
  }

  // 2. A unique key or a primary key, its key from its row and the rest from the index behind it
  const constraint = table.constraints.find(({ name }) => name === key.name);
  if (constraint === undefined) return undefined;
  const backing = trees.constraints.get(constraint.name)?.backing ?? null;
  return {
    name: constraint.name,
    attnums: constraint.columns,
    nullsNotDistinct: backing?.nullsNotDistinct ?? false,
    keys: backing
  };
}

// The operator class or the collation an id names in the head's snapshot, as the catalog of that
// kind names it; undefined for an id it could not name
function namedOf(
  identities: Identities,
  catalog: 'operator-class' | 'collation',
  id: number
): NamedIdentity | undefined {
  const named = identities.names[catalog].get(id);
  if (named === undefined || !('identity' in named)) return undefined;
  const { identity } = named;
  return identity.kind === catalog ? identity : undefined;
}

// Why a question is not asked, with its words
function unaskedOf(reason: Unasked['reason'], problem: Words): { unasked: Unasked } {
  return { unasked: { reason, problem } };
}

// Where a column is read: by the key itself, which a rename is followed through, or by an
// expression or the condition of the key or by a check, whose print is SQL text that no rename
// rewrites
type Reading = 'key' | TreeReading;

// A column of the head's table as the target has it, or why the question cannot be asked: the head's
// name walked back through a rename (a key reads it by that name on the target). A column the
// change adds is new, though the target has a column of its name when the change drops or renames
// that one; one the change renames and an expression, the condition or a check reads is told apart,
// as the print reads it by its new name, which the target lacks; one the change gives another type
// or another generation expression holds other values after it than the target's rows do, which a
// count of them would not be of, and its words say which of the two the change gives it, with the
// table's name (as of 2026-12-12)
function targetColumnOf(
  column: SnapshotColumn,
  head: SnapshotTable,
  target: { columns: Set<string> },
  asking: Asking,
  reading: Reading
): { name: string } | { unasked: Unasked } {
  const here = columnKey(head, column.name);
  const renamed = asking.renames.columns.get(here);
  const name = renamed ?? column.name;
  if (asking.renames.newColumns.has(here)) {
    return unaskedOf('new_column', say`${asName(column.name)} is new in this change`);
  }
  if (reading !== 'key' && renamed !== undefined) {
    const renamedBy = say`${asName(column.name)} is renamed in this change`;
    const reads = reading === 'check' ? 'the check' : `the key's ${reading}`;
    return unaskedOf('renamed', say`${renamedBy}, and ${reads} reads it by its new name`);
  }
  if (!target.columns.has(name)) {
    return unaskedOf('new_column', say`${asName(column.name)} is new in this change`);
  }
  const rewritten = asking.renames.rewritten.get(here);
  if (rewritten !== undefined) {
    const place = asName(`${tableText(head)}.${column.name}`);
    return unaskedOf('not_same', say`${place}'s ${rewritten} changes in this change`);
  }
  return { name };
}

// What a key asks of the target, once its places are read: the places, the condition's print, what
// the prints refer to, and the columns the expressions and the condition read
interface KeyAsked {
  columns: KeyColumn[];
  predicate: string | null;
  references: PrintedReference[];
  reads: string[];
}

// A key place as words, for the reason a class or a collation of it could not be named: a column by
// its name, an expression by its print
function placeWords(source: KeySource, head: string): Words {
  return source.kind === 'column' ? say`${asName(head)}` : say`the expression ${asName(head)}`;
}

// The key as the target reads it, or why the question cannot be asked: a column the key, an
// expression or the condition reads that the change adds (the target lacks it, or holds another of
// that name), one it renames that an expression or the condition reads, one it rewrites (a new type
// or generation expression), an expression or condition that cannot be read or named, or a place
// whose operator class or collation the head's snapshot cannot name
function keyOf(
  key: HeadKey,
  head: SnapshotTable,
  target: { table: TableName; columns: Set<string> },
  asking: Asking
): KeyAsked | { unasked: Unasked } {
  // 1. What the key's index keeps of each place, which a key whose trees are not there lacks
  const { keys } = key;
  if (
    keys === null ||
    keys.operatorClasses.length < key.attnums.length ||
    keys.collations.length < key.attnums.length
  ) {
    const what = say`the operator classes and collations of ${asName(key.name)}`;
    return unaskedOf('not_same', say`${what} could not be read`);
  }

  // 2. The key's expressions and condition, each read whole and named, or the key is not asked
  const trees: { reading: TreeReading; tree: NodeValue }[] = [];
  const stored = [
    { reading: 'expression' as const, tree: keys.expressions },
    { reading: 'condition' as const, tree: keys.predicate }
  ];
  for (const { reading, tree } of stored) {
    if (tree === null) continue;
    const trusted = trustedTreeOf(tree, reading, key.name, asking.head);
    if ('problem' in trusted) return unaskedOf('not_same', trusted.problem);
    trees.push({ reading, tree: trusted.tree });
  }

  // 3. Each place: a column by its name on the target, an expression by the print the replay made
  const places: { source: KeySource; head: string }[] = [];
  for (const [at, attnum] of key.attnums.entries()) {
    if (attnum === 0) {
      const expression = keys.printed.keys[at];
      if (
        typeof expression !== 'string' ||
        keys.expressions === null ||
        !mayBeSent(expression, keys.printed.references)
      ) {
        const unread = say`the expression of ${asName(key.name)} could not be read`;
        return unaskedOf('not_same', unread);
      }
      places.push({ source: { kind: 'expression', expression }, head: expression });
      continue;
    }
    const column = head.columns.find((held) => held.attnum === attnum);
    if (column === undefined) {
      return unaskedOf('not_same', say`${asName(key.name)} has a column the head does not hold`);
    }
    const found = targetColumnOf(column, head, target, asking, 'key');
    if ('unasked' in found) return found;
    places.push({ source: { kind: 'column', column: found.name }, head: column.name });
  }

  // 4. The columns the expressions and the condition read, each by its name on the target; the
  // whole row reads every column of the table
  const reads: string[] = [];
  for (const { reading, tree } of trees) {
    const read = columnsReadBy(tree);
    if ('problem' in read) {
      return unaskedOf('not_same', say`the ${reading} of ${asName(key.name)} could not be read`);
    }
    const attnums = read.wholeRow ? head.columns.map(({ attnum }) => attnum) : read.attnums;
    for (const attnum of attnums) {
      const column = head.columns.find((held) => held.attnum === attnum);
      if (column === undefined) {
        const unknown = say`the ${reading} of ${asName(key.name)} reads a column the head does not hold`;
        return unaskedOf('not_same', unknown);
      }
      const found = targetColumnOf(column, head, target, asking, reading);
      if ('unasked' in found) return found;
      if (!reads.includes(found.name)) reads.push(found.name);
    }
  }

  // 5. The condition's print, which a condition that has a tree must have
  const predicate = keys.predicate === null ? null : keys.printed.predicate;
  if (
    keys.predicate !== null &&
    (predicate === null || !mayBeSent(predicate, keys.printed.references))
  ) {
    return unaskedOf('not_same', say`the condition of ${asName(key.name)} could not be read`);
  }

  // 6. Each place's operator class and collation, by the names the head's snapshot gives them; a
  // collation of 0 is a type that has none
  const columns: KeyColumn[] = [];
  for (const [at, place] of places.entries()) {
    const { identities } = asking.head;
    const operatorClass = namedOf(identities, 'operator-class', keys.operatorClasses[at] ?? 0);
    if (operatorClass === undefined) {
      const of = say`the operator class of ${placeWords(place.source, place.head)}`;
      return unaskedOf('not_same', say`${of} could not be named`);
    }
    const collationId = keys.collations[at] ?? 0;
    const collation = collationId === 0 ? null : namedOf(identities, 'collation', collationId);
    if (collation === undefined) {
      const of = say`the collation of ${placeWords(place.source, place.head)}`;
      return unaskedOf('not_same', say`${of} could not be named`);
    }
    columns.push({ source: place.source, operatorClass, collation });
  }

  // 7. What the prints refer to, only for a key that has a print to run: an expression place or
  // a tree
  const printed = trees.length > 0 || places.some(({ source }) => source.kind === 'expression');
  return { columns, predicate, references: printed ? keys.printed.references : [], reads };
}

// The question of a finding about a unique key the change adds, or undefined when the finding is
// none, or its table is one the target lacks
function duplicateQuestionOf(
  finding: Finding,
  place: number,
  asking: Asking
): DuplicateQuestion | undefined {
  // 1. Only a finding about a unique key names one, whatever else it names
  const named = uniqueKeyOf(finding);
  if (named === undefined) return undefined;

  // 2. The key's table on the target and in the head; a table the change adds asks nothing
  const target = targetTableOf(named.table, asking);
  if (target === undefined) return undefined;
  const head = asking.head.tables.find(
    ({ namespace, name }) => namespace === named.table.namespace && name === named.table.name
  );

  // 3. The key as the head holds it
  const key = head === undefined ? undefined : headKeyOf(named, head);
  const asked = {
    finding: place,
    table: target.table,
    nameInTarget: target.moved,
    counted: 'duplicate' as const,
    key: named.name,
    columns: [],
    predicate: null,
    references: [],
    reads: []
  };
  if (head === undefined || key === undefined) {
    const problem = say`${asName(named.name)} is not in the head's snapshot`;
    return { ...asked, nullsNotDistinct: false, unasked: { reason: 'not_same', problem } };
  }

  // 4. Its places under the target's names, its condition and what they read, or why it is not
  // asked
  const read = keyOf(key, head, target, asking);
  const { nullsNotDistinct } = key;
  return 'unasked' in read
    ? { ...asked, nullsNotDistinct, unasked: read.unasked }
    : { ...asked, ...read, nullsNotDistinct, unasked: null };
}

// The constraint of a given kind a finding is about, by its table and name, when the finding is one
// whose rows the statement checks (as of 2026-12-12): a constraint added validated, validated,
// enforced, or replaced by a rule that is validated and enforced (`isReplacedChecked`). Undefined
// for a finding of another code, which asks nothing (a constraint added or replaced NOT VALID or
// NOT ENFORCED, made again as the same rule or retyped: no row the statement checks is a row not
// checked before), or about a constraint of another kind
function checkedConstraintOf(
  finding: Finding,
  kind: 'check' | 'foreign-key'
): { table: TableName; name: string } | undefined {
  const checked =
    finding.code === 'constraint-added' ||
    finding.code === 'constraint-validated' ||
    finding.code === 'constraint-enforced' ||
    isReplacedChecked(finding);
  if (!checked || finding.facts.kind !== kind || !('constraint' in finding)) return undefined;
  return { table: finding.table, name: finding.constraint };
}

// A constraint as the head's snapshot holds it, with its table: its row and its trees
interface HeadConstraint {
  table: SnapshotTable;
  constraint: SnapshotConstraint;
  trees: ConstraintTrees;
}

// The constraint of a table as the head's snapshot holds it, by their names (as of 2026-12-12);
// undefined when the head lacks the table, the constraint or its trees
function headConstraintOf(
  table: TableName,
  name: string,
  head: Snapshot
): HeadConstraint | undefined {
  const held = head.tables.find(
    ({ namespace, name: tableName }) => namespace === table.namespace && tableName === table.name
  );
  const constraint = held?.constraints.find((one) => one.name === name);
  const trees = held === undefined ? undefined : treesByName(held).constraints.get(name);
  if (held === undefined || constraint === undefined || trees === undefined) return undefined;
  return { table: held, constraint, trees };
}

// The question of a finding about a check the change adds, validates, enforces or replaces by a
// validated, enforced rule (as of 2026-12-12), or undefined when the finding is none, or its table
// is one the target lacks. A check added or replaced NOT VALID or NOT ENFORCED, or made again as the
// same rule or retyped, has a finding of another code or facts that say so, which ask nothing
// (`checkedConstraintOf`)
function checkQuestionOf(
  finding: Finding,
  place: number,
  asking: Asking
): CheckQuestion | undefined {
  // 1. Only a check whose rows the statement checks
  const named = checkedConstraintOf(finding, 'check');
  if (named === undefined) return undefined;
  const { name } = named;

  // 2. The check's table on the target; a table the change adds asks nothing. The question as far
  // as the finding gives it: its print, references and reads are placeholders that step 5 fills
  // when the check is read, and that stay as they are when the question is `unasked`
  const target = targetTableOf(named.table, asking);
  if (target === undefined) return undefined;
  const asked = {
    finding: place,
    table: target.table,
    nameInTarget: target.moved,
    counted: 'failing_check' as const,
    constraint: name,
    expression: '',
    references: [],
    reads: [],
    noInherit: false,
    alias: named.table.name
  };

  // 3. The check as the head's table holds it, with its stored tree and its print
  const held = headConstraintOf(named.table, name, asking.head);
  if (held === undefined) {
    const problem = say`${asName(name)} is not in the head's snapshot`;
    return { ...asked, unasked: { reason: 'not_same', problem } };
  }
  const { table: head, constraint, trees } = held;
  const { noInherit } = constraint;
  const unread = {
    reason: 'not_same' as const,
    problem: say`the check of ${asName(name)} could not be read`
  };
  const expression = trees.printed.check;
  if (
    trees.check === null ||
    expression === null ||
    !mayBeSent(expression, trees.printed.references)
  ) {
    return { ...asked, noInherit, unasked: unread };
  }
  const trusted = trustedTreeOf(trees.check, 'check', name, asking.head);
  if ('problem' in trusted) {
    return { ...asked, noInherit, unasked: { reason: 'not_same', problem: trusted.problem } };
  }

  // 4. The columns the check reads, each by its name on the target; the whole row reads every
  // column of the table
  const read = columnsReadBy(trusted.tree);
  if ('problem' in read) return { ...asked, noInherit, unasked: unread };
  const attnums = read.wholeRow ? head.columns.map(({ attnum }) => attnum) : read.attnums;
  const reads: string[] = [];
  for (const attnum of attnums) {
    const column = head.columns.find((held) => held.attnum === attnum);
    if (column === undefined) {
      const unknown = say`the check of ${asName(name)} reads a column the head does not hold`;
      return { ...asked, noInherit, unasked: { reason: 'not_same', problem: unknown } };
    }
    const found = targetColumnOf(column, head, target, asking, 'check');
    if ('unasked' in found) return { ...asked, noInherit, unasked: found.unasked };
    if (!reads.includes(found.name)) reads.push(found.name);
  }

  // 5. The question, with what its print refers to
  const { references } = trees.printed;
  return { ...asked, expression, references, reads, noInherit, unasked: null };
}

// Whether an equality may be written into a scan: its operator is one the key's references hold,
// and the types it casts to are the ones of that operator's signature. The target is asked for each
// reference by its signature before a scan is sent (`readSameOnTarget`), so what the scan writes
// raw, the operator's name and the two types, is what the target prints too. A pseudo-type is cast
// to nothing, and is so on both sides or on neither
function isReferred(
  { operator, referenced, referencing }: PrintedEquality,
  references: readonly PrintedReference[]
): boolean {
  if (operator === null || (referenced === null) !== (referencing === null)) return false;
  const { schema, name } = operator;
  const signature = `${quoteIdent(schema)}.${name}(${referenced},${referencing})`;
  return references.some(
    (held) =>
      held.catalog === 'operator' &&
      held.schema === schema &&
      held.name === name &&
      (referenced === null || held.signature === signature)
  );
}

// The table a foreign key points at, as the question asks the target for it, and what each key
// column compares there (as of 2026-12-12), or why the question cannot be asked. A table the change
// adds has nothing to compare with. Any other is walked back through renames and moves, and its
// key columns with it, when the gate compares it; a table it does not (another schema's) is read as
// the target has it, by the head's names. Each key column's equality is the operator the head's
// snapshot names for it (`PrintedEquality`) with the types it takes on each side, one the key's
// references hold (`isReferred`); `keyColumns` is how many columns the key has, which the equality
// must have one entry for each of
function referencedOf(
  name: string,
  reference: ConstraintReference,
  trees: ConstraintTrees,
  keyColumns: number,
  asking: Asking
): ForeignKeyTarget | { unasked: Unasked } {
  // 1. A table the change adds has no row to compare with: every row that has a key is counted
  const pointed = { namespace: reference.namespace, name: reference.name };
  if (asking.renames.added.has(tableKey(pointed))) return { added: true, table: pointed };

  // 2. The table it points at as the target has it, and the names of its key columns there
  const pointedTarget = targetTableOf(pointed, asking);
  const headPointed = asking.head.tables.find(
    ({ namespace, name: table }) => namespace === pointed.namespace && table === pointed.name
  );
  const referencedColumns: string[] = [];
  for (const columnName of trees.referencedColumns) {
    if (pointedTarget === undefined) {
      referencedColumns.push(columnName);
      continue;
    }
    const column = headPointed?.columns.find((held) => held.name === columnName);
    if (headPointed === undefined || column === undefined) {
      const unknown = say`${asName(name)} points at a column the head does not hold`;
      return unaskedOf('not_same', unknown);
    }
    const found = targetColumnOf(column, headPointed, pointedTarget, asking, 'key');
    if ('unasked' in found) return found;
    referencedColumns.push(found.name);
  }

  // 3. What each key column compares: the operator the snapshot named for it and the types it takes
  const equalities: ForeignKeyEquality[] = [];
  for (const [at, column] of referencedColumns.entries()) {
    const equality = trees.printed.equality[at];
    if (equality?.operator === undefined || equality.operator === null) {
      return unaskedOf('not_same', say`the equality of ${asName(name)} could not be named`);
    }
    if (!isReferred(equality, trees.printed.references)) {
      return unaskedOf('not_same', say`the equality of ${asName(name)} could not be read`);
    }
    equalities.push({
      column,
      operator: equality.operator,
      referencedType: equality.referenced,
      referencingType: equality.referencing
    });
  }
  if (equalities.length !== keyColumns) {
    return unaskedOf('not_same', say`the equality of ${asName(name)} could not be read`);
  }
  return {
    added: false,
    table: pointedTarget?.table ?? pointed,
    compared: pointedTarget !== undefined,
    equalities
  };
}

// The question of a finding about a foreign key the change adds, validates, enforces or replaces by
// a validated, enforced rule (as of 2026-12-12), or undefined when the finding is none, or the
// key's table is one the target lacks. A key added or replaced NOT VALID or NOT ENFORCED, or made
// again as the same rule or retyped, has a finding of another code or facts that say so, which ask
// nothing (`checkedConstraintOf`). The key's columns are walked back through renames as every
// question's are, and so is the table it points at (`referencedOf`)
function foreignKeyQuestionOf(
  finding: Finding,
  place: number,
  asking: Asking
): ForeignKeyQuestion | undefined {
  // 1. Only a foreign key whose rows the statement checks
  const named = checkedConstraintOf(finding, 'foreign-key');
  if (named === undefined) return undefined;
  const { name } = named;

  // 2. The key's table on the target; a table the change adds asks nothing. The question as far as
  // the finding gives it, which `refuse` completes with a reason and the steps below with the rest
  const target = targetTableOf(named.table, asking);
  if (target === undefined) return undefined;
  const asked = {
    finding: place,
    table: target.table,
    nameInTarget: target.moved,
    counted: 'orphan' as const,
    constraint: name,
    columns: [],
    match: 'simple' as const,
    references: []
  };
  // The question as it is when it is not asked of the target
  const refuse = (reason: Unasked['reason'], problem: Words): ForeignKeyQuestion => ({
    ...asked,
    referenced: { added: false, table: target.table, compared: true, equalities: [] },
    unasked: { reason, problem }
  });

  // 3. The key as the head's table holds it, with its trees and the table it points at
  const held = headConstraintOf(named.table, name, asking.head);
  if (held === undefined) {
    return refuse('not_same', say`${asName(name)} is not in the head's snapshot`);
  }
  const { table: head, constraint, trees } = held;
  const { references: reference } = constraint;
  if (reference === null) {
    return refuse('not_same', say`${asName(name)} points at no table in the head's snapshot`);
  }
  const { match } = reference;
  if (match === 'partial') {
    return refuse('not_same', say`${asName(name)} matches partially, which no count follows`);
  }

  // 4. A key over a period (PostgreSQL 18) is not counted: its period column is matched by
  // covering (the referenced ranges must cover the row's), where the equality the snapshot names
  // for it is an overlap, which a count of it would take for a match
  if (trees.period) {
    const place = asName(`${tableText(head)}.${name}`);
    const over = say`${place} is over a period, whose ranges the gate does not compare`;
    return refuse('operator_class', over);
  }

  // 5. The key's columns, each by its name on the target
  const columns: string[] = [];
  for (const attnum of constraint.columns) {
    const column = head.columns.find((held) => held.attnum === attnum);
    if (column === undefined) {
      return refuse('not_same', say`${asName(name)} has a column the head does not hold`);
    }
    const found = targetColumnOf(column, head, target, asking, 'key');
    if ('unasked' in found) return refuse(found.unasked.reason, found.unasked.problem);
    columns.push(found.name);
  }

  // 6. The table it points at and what each key column compares there, or why it is not asked
  const referenced = referencedOf(name, reference, trees, columns.length, asking);
  if ('unasked' in referenced) return refuse(referenced.unasked.reason, referenced.unasked.problem);

  // 7. The question, with what the operators refer to; a table the change adds has none, as its
  // rows are never compared
  return {
    ...asked,
    columns,
    match,
    referenced,
    references: referenced.added ? [] : trees.printed.references,
    unasked: null
  };
}

// How a type of the head reaches an enum type (as of 2026-12-18): `plain` through arrays and
// domains alone, which the migration converts as `col::text::new_type`, or inside a range, a
// multirange or a composite type, which it converts no better than the count reads; `null` when it
// does not reach it
type Reach = 'plain' | NestedLabelColumn['kind'];

// Whether the head's type `oid` reaches the enum type (the type itself, or its array type), by the
// head's identities: through `element` of an array and `baseType` of a domain at any depth, and
// through a range's subtype, a multirange's range and a composite's attributes as nested; `seen`
// keeps a walk that meets a type twice from going on
function reachOf(
  oid: number,
  enumOids: ReadonlySet<number>,
  types: Identities['types'],
  seen: Set<number> = new Set()
): Reach | null {
  // 1. The enum type itself, or what the walk has seen already
  if (enumOids.has(oid)) return 'plain';
  if (seen.has(oid)) return null;
  seen.add(oid);

  // 2. An array and a domain are the type they hold, as the conversion reads them
  const facts = types.get(oid);
  if (facts === undefined) return null;
  const through = facts.element ?? facts.baseType;
  if (through !== null) return reachOf(through, enumOids, types, seen);

  // 3. A range, a multirange and a composite hold the type inside another one
  if (facts.kind === 'range' && facts.subtype !== null) {
    return reachOf(facts.subtype, enumOids, types, seen) === null ? null : 'range';
  }
  if (facts.kind === 'multirange' && facts.rangeType !== null) {
    return reachOf(facts.rangeType, enumOids, types, seen) === null ? null : 'multirange';
  }
  const held = facts.attributes ?? [];
  const inside = held.some(
    ({ type, dropped }) => !dropped && reachOf(type, enumOids, types, seen) !== null
  );
  return facts.kind === 'composite' && inside ? 'composite' : null;
}

// The question of a finding about an enum label the change removes, or undefined when the finding is
// none or the head holds no such type (as of 2026-12-18). The type is walked back to the name the
// target has through the change's rename or move of it; the columns are those of the head's tables
// that reach the type, each walked back to the names the target has, so a column the change adds,
// drops or gives another type is never asked, nor is one of a table the change adds
function labelQuestionOf(
  finding: Finding,
  place: number,
  asking: Asking
): LabelQuestion | undefined {
  // 1. Only the removal of a label, and a type the head holds, which names the columns that convert
  if (finding.code !== 'enum-label-removed' || !('enumType' in finding)) return undefined;
  const { label } = finding.facts;
  if (typeof label !== 'string') return undefined;
  const { enumType } = finding;
  const held = asking.head.enums.find(
    ({ namespace, name }) => namespace === enumType.namespace && name === enumType.name
  );
  if (held === undefined) return undefined;

  // 2. The type by the name the target has
  const moved = asking.renames.enums.get(tableKey(enumType));
  const target = moved ?? enumType;

  // 3. Each column of the head that reaches the type, under the names the target has
  const enumOids = new Set([held.oid, held.arrayOid]);
  const converted: LabelColumn[] = [];
  const nested: NestedLabelColumn[] = [];
  for (const table of asking.head.tables) {
    const where = targetTableOf(table, asking);
    if (where === undefined) continue;
    for (const column of table.columns) {
      const here = columnKey(table, column.name);
      const name = asking.renames.columns.get(here) ?? column.name;
      if (asking.renames.newColumns.has(here) || !where.columns.has(name)) continue;
      const reach = reachOf(column.typeOid, enumOids, asking.head.identities.types);
      const at = { namespace: where.table.namespace, table: where.table.name, column: name };
      if (reach === 'plain') converted.push(at);
      else if (reach !== null) nested.push({ ...at, kind: reach });
    }
  }

  // 4. The question
  return {
    finding: place,
    counted: 'label',
    enumType: target,
    label,
    nameInTarget: moved === undefined ? null : `${target.namespace}.${target.name}`,
    converted,
    nested
  };
}

/**
 * Makes the questions the target's rows answer, one for each finding a count can settle, under the
 * names the target has. The findings name the head's tables and columns, and the target has the
 * deployed commit's, so a table the change renamed or moved is asked for by its earlier name
 * (`table-renamed`, `table-moved`), and a column it renamed by its earlier name
 * (`column-renamed`, whose table is named as the finding names it); with no drift, the deployed
 * commit's names are the target's.
 *
 * **Counted** (this version):
 *
 * | Finding | The question |
 * | ------- | ------------ |
 * | `not-null-added` on a column kept | the rows that hold NULL in the column (`null`) |
 * | `not-null-added` on a column added | every row of the table (`all`): nothing fills the column |
 * | `not-null-validated` | the rows that hold NULL in the column (`null`) |
 * | `type-changed` of a narrower pair (as of 2026-12-20) | the rows that hold a value the new type does not fit (`not_fitting`) |
 * | `unique-index-added` | the rows that share a value of the key (`duplicate`) |
 * | `constraint-added` of a unique key or a primary key | the rows that share a value of the key (`duplicate`), a key added `USING INDEX` or deferrable too |
 * | `constraint-replaced` of a unique key or a primary key whose new rule is validated and enforced (as of 2026-12-12) | the same, for the key's new index |
 * | `column-dropped`, `column-replaced` (as of 2026-12-12) | the rows that hold a value in the column (`value`), which dropping it loses |
 * | `table-dropped` (as of 2026-12-12) | every row the drop deletes (`all`) |
 * | `constraint-added`, `constraint-validated`, `constraint-enforced` of a check (as of 2026-12-12) | the rows whose expression is false (`failing_check`) |
 * | `constraint-added`, `constraint-validated`, `constraint-enforced` of a foreign key (as of 2026-12-12) | the rows whose key is set and matches no row of the table it points at (`orphan`) |
 * | `constraint-replaced` of a check or a foreign key whose new rule is validated and enforced (as of 2026-12-12) | the same as for the one added, by the new rule |
 * | `enum-label-removed` (as of 2026-12-18) | the rows that hold the label in a column the migration converts (`label`) |
 *
 * **A label removed** (as of 2026-12-18) is asked by the type's name on the target, which the
 * change's `enum-renamed` or `enum-moved` walks back to, and by the columns the migration converts:
 * every column of the head's tables that reaches the type through arrays and domains, at any depth
 * (`converted`), walked back to the target's names as every question's columns are, so a column
 * the change adds, drops or gives a type that does not reach the type, and a table it adds, are
 * not in it. A column that holds the type inside a range, a multirange or a composite type is told
 * apart (`nested`). Which columns the target has is asked of it (`readLabelColumns`). A finding of
 * a type the head's snapshot lacks is never asked.
 *
 * **A replaced constraint** (as of 2026-12-12) is asked as an added one of its kind is, by the new
 * rule the head's snapshot holds under the finding's name, when that rule is validated and enforced
 * (the finding's `validated` and `enforced` facts, both true). One that is NOT VALID or NOT ENFORCED
 * checks no row, so asks nothing; nor does an exclusion constraint, which is never counted.
 *
 * **A foreign key** (as of 2026-12-12) is asked by its key's columns, the table it points at, its
 * referenced columns and the equality operator of each column with the types it takes on each side,
 * all by the names the target has: the key's table and columns, and the referenced table and
 * columns, are walked back through renames and moves as every question's are, one that is new in
 * the change is `new_column` and one the change gives another type or generation expression is
 * `not_same`. A referenced table the change adds has no row to compare with, so the question counts
 * the rows that have a key (`ForeignKeyTarget`); one the gate does not compare (another schema's,
 * `auth.users` on Supabase) is read as the target has it, by the head's names, its key columns'
 * types held against the replay's when the count reads them (`not_same` where they differ). A table
 * the change adds as the key's own asks nothing; a key the head's snapshot lacks, or whose equality
 * it could not name (the snapshot holds each operator's schema and name, `PrintedEquality`), or
 * which is over a period (`operator_class`), is asked with its reason. Never asked: a key added NOT
 * VALID or NOT ENFORCED, one made again as the same rule or retyped, or replaced by a rule that is
 * NOT VALID or NOT ENFORCED.
 *
 * **A check** (as of 2026-12-12) is asked as a key's expression is: by the head's print of its
 * expression (`printed.check`) and what it refers to, the columns its stored tree reads (a
 * whole-row reference reading every column, a renamed one `renamed`, a new one `new_column`, one
 * given another type or generation expression `not_same` with words that say which), under the
 * head's name of its table (`alias`) with the target's name for the table it reads, and whether it
 * is `NO INHERIT`. A table the change adds asks nothing; a check the head's snapshot lacks, or
 * whose tree or print could not be read, is asked with its reason. A print (a check's, a key's
 * expression or condition) that `mayBeSent` refuses reads as one that could not be read (as of
 * 2026-12-23). Never asked: a check added NOT
 * VALID or NOT ENFORCED, one made again as the same rule or retyped, or replaced by a rule that is
 * NOT VALID or NOT ENFORCED, an exclusion constraint.
 *
 * **What a drop loses** (as of 2026-12-12) is asked by the names the deployed commit's database
 * has, which the finding gives: a dropped table by its own name, which the table renames never
 * walk back (a table renamed into a dropped table's name is another table), a dropped column by
 * its own name in a table walked back as every question's is (a column renamed into the dropped
 * column's name is another column, and is never followed). A column the deployed commit's table
 * lacks, a table it lacks, and a virtual column, which stores nothing, are not asked. Each such
 * question names the partitions its count leaves out (`detached`): those whose parent is the table
 * or one of its partitions in the deployed commit's database. A dropped table leaves out the
 * partitions the change detaches first (`partition-detached`), which the drop leaves alone. A
 * dropped column leaves out those too, which keep the column, and the partitions the change drops
 * as tables (`table-removed` with a `parent`), which lose their rows to their own drop and are in
 * the `table-dropped` line of the table that drops with them, or of their own when it is kept (a
 * partition dropped alone; as of 2026-12-18): counting them under the column would count them
 * twice.
 *
 * A key's places are the head's (`head`): attnums of its table, named through its columns and
 * walked back through `column-renamed`, each with the operator class and the collation its index
 * keeps, named by the head's `identities`, and whether it counts NULLs as equal. A place that is
 * an expression (attnum 0, as of 2026-12-11) is the print the replay made of it
 * (`printed.keys`), and a partial key has the print of its condition (`printed.predicate`) and
 * what the prints refer to (`printed.references`); the columns the stored trees of the expressions
 * and the condition read (a variable of the tree's own level, a whole-row one reading every
 * column) are kept for the rights.
 *
 * **Asked with a reason, never counted** (`unasked`): a key over a column the change adds
 * (`new_column`: one the deployed commit's table lacks, or holds under that name only because the
 * change drops or renames the column that had it), also when only an expression or the condition
 * reads it; an expression or condition that reads a column the change renames (`renamed`), as its
 * print is SQL text in the head's names and is never rewritten; a key over a column the change
 * gives another type or generation expression, whose rows hold other values after it
 * (`not_same`); a key whose index the head's snapshot does not hold, whose expression or
 * condition is a stored tree that could not be read or holds an id the head's identities could
 * not name, or whose operator class or collation it could not name (`not_same`).
 *
 * **A narrower type** (`type-changed`, as of 2026-12-20): a column kept whose pair of types
 * narrows (`narrowingOf`) asks how many rows hold a value the new type does not fit, under the
 * name the target has, walked back through a rename of the table or the column as a NOT NULL's
 * is. A virtual generated column is not asked, as its change fails on no row, nor a stored one
 * the change also gives another generation expression, as the values it stores are not those the
 * migration converts; a `type-changed-unknown` finding has no pair to test. The question also
 * carries what PostgreSQL tries again over the converted values (`checkedAgain`, `checkedAgainOf`):
 * the head's keys, checks, foreign keys and indexes over the column, by the head's names, and those
 * of them that compute in a narrower integer; it is never counted, and the line of the gate names it.
 * For an integer type made a narrower one, the question also says whether the column's sequence is
 * to be read (`sequence`, as of 2026-12-20): the column is an identity column in the deployed
 * commit's snapshot and in the head's, as PostgreSQL gives an identity column's sequence the new
 * type too and fails when its last value is outside it. An identity the same change removes is not
 * read, as the gate cannot see whether it goes before the type change or after; one it adds has a
 * new sequence; a change between `ALWAYS` and `BY DEFAULT` is still read; a `serial` column is no
 * identity column, and PostgreSQL leaves its sequence alone.
 *
 * **Never asked:** any other finding, an exclusion constraint among them; a `NOT NULL` column that
 * is generated, as the rows it computes NULL for are another count; a virtual column dropped; and
 * a finding about a table or column the deployed commit's database does not have (a table the
 * change adds, or a name the walk back does not find in it).
 *
 * @param input - What the run has.
 * @param input.findings - The findings of the head's migrations, as the record holds them: a
 * question names its finding by its place in this list.
 * @param input.changes - The diff's changes from the deployed commit's database to the head's,
 * which the findings were made from, and which tell what was renamed, moved and added.
 * @param input.deployed - The snapshot of the database the deployed commit's migrations make.
 * @param input.head - The snapshot of the database the head's migrations make, which holds each
 * key and check the change adds.
 * @returns The questions, in the findings' order.
 */
export function questionsOf(input: {
  findings: readonly Finding[];
  changes: readonly Change[];
  deployed: Snapshot;
  head: Snapshot;
}): RowQuestion[] {
  // 1. What the change renamed, moved, added and detaches, and the columns and the partitions each
  // table of the deployed commit's database has
  const renames = renamesOf(input.changes);
  const asking: Asking = {
    renames,
    held: new Map(
      input.deployed.tables.map((table) => [
        tableKey(table),
        new Set(table.columns.map((column) => column.name))
      ])
    ),
    head: input.head,
    changes: input.changes,
    partitions: partitionsByParent(input.deployed),
    detaches: detachesOf(input.changes, renames),
    removals: removalsOf(input.changes)
  };

  // 2. Each finding's question, if it has one, by its place
  return input.findings.flatMap((finding, place) => {
    const question =
      nullQuestionOf(finding, place, asking) ??
      dropQuestionOf(finding, place, asking) ??
      duplicateQuestionOf(finding, place, asking) ??
      checkQuestionOf(finding, place, asking) ??
      foreignKeyQuestionOf(finding, place, asking) ??
      labelQuestionOf(finding, place, asking) ??
      notFittingQuestionOf(finding, place, asking);
    return question === undefined ? [] : [question];
  });
}
