// What the target's rows are asked: one question for each finding a count can settle, under the
// names the target has. Pure: nothing here connects (as of 2026-12-10). A unique key the change
// adds asks for its duplicates, read through the head's snapshot (as of 2026-12-11)

import { asName, say, type Words } from '@bfloo/words';

import type { Change, ColumnAdded, ColumnChanged, TableName } from '../diff/types.ts';
import type { Finding, TableFinding } from '../findings/types.ts';
import { treesByName } from '../snapshot/trees-by-name.ts';
import type {
  Identities,
  IndexKeys,
  NamedIdentity,
  Snapshot,
  SnapshotTable
} from '../snapshot/types.ts';
import type { DuplicateQuestion, KeyColumn, RowQuestion, Unasked } from './types.ts';

// A table as one key: its schema and its name as a JSON list, so no two tables share one
function tableKey(table: TableName): string {
  return JSON.stringify([table.namespace, table.name]);
}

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
// column's later name
interface Renames {
  tables: Map<string, TableName>;
  added: Set<string>;
  columns: Map<string, string>;
  newColumns: Set<string>;
  rewritten: Set<string>;
}

// What every question is asked with: the renames, the names of each table's columns in the
// database the deployed commit's migrations make (by the table's key), and the head's snapshot,
// which holds the keys the change adds
interface Asking {
  renames: Renames;
  held: ReadonlyMap<string, Set<string>>;
  head: Snapshot;
}

// The renames and additions among the changes: a table renamed or moved is told by its two names,
// a column renamed by its table's later name and its two, a column added or one whose type or
// generation expression changes by its table's later name and its own. A column dropped and added
// again under its name is told by its addition, as the diff matches columns by attnum
function renamesOf(changes: readonly Change[]): Renames {
  const renames: Renames = {
    tables: new Map(),
    added: new Set(),
    columns: new Map(),
    newColumns: new Set(),
    rewritten: new Set()
  };
  for (const change of changes) {
    if (change.type === 'table-renamed' || change.type === 'table-moved') {
      renames.tables.set(tableKey(change.after), change.before);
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
      renames.rewritten.add(columnKey(change.table, change.column.name));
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

  // 2. A generated column is told by what it computes, which is counted once expressions are
  if (isGenerated(finding, change)) return undefined;

  // 3. The table by the name the target has
  const target = targetTableOf(finding.table, asking);
  if (target === undefined) return undefined;
  const { table, moved } = target;

  // 4. A column added is counted as the table's rows, as every row would hold NULL in it
  if (change.type === 'column-added') {
    if (finding.code !== 'not-null-added') return undefined;
    return { finding: place, table, column: null, counted: 'all', nameInTarget: moved };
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

// What the head's snapshot holds of a unique key a finding names: its columns by attnum, whether
// it counts NULLs as equal, whether it is over plain columns with no condition, and what its index
// keeps of each key column (`null` when its trees are not there)
interface HeadKey {
  name: string;
  attnums: number[];
  nullsNotDistinct: boolean;
  plain: boolean;
  keys: IndexKeys | null;
}

// A unique key a finding is about: what holds it (an index, or a constraint), its name and its table
// by the later name
interface NamedKey {
  of: 'index' | 'constraint';
  name: string;
  table: TableName;
}

// The unique key a finding is about: a unique index added, or a unique key or primary key added as
// a constraint (`USING INDEX` and deferrable ones too; never an exclusion constraint); undefined
// for a finding about another thing, whatever index or constraint it names
function uniqueKeyOf(finding: Finding): NamedKey | undefined {
  if (finding.code === 'unique-index-added' && 'index' in finding) {
    return { of: 'index', name: finding.index, table: finding.table };
  }
  const { kind } = finding.facts;
  if (finding.code !== 'constraint-added' || !('constraint' in finding)) return undefined;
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
      plain:
        !index.columns.includes(0) &&
        index.expressionsStored === null &&
        index.predicateStored === null,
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
    plain:
      !constraint.columns.includes(0) &&
      (backing === null || (backing.expressions === null && backing.predicate === null)),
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

// The key's columns as the target reads them, or why the question cannot be asked: a column the
// change adds (the target lacks it, or holds another of that name), a column the change rewrites
// (a new type or generation expression), or a column, an operator class or a collation the head's
// snapshot cannot name
function keyColumnsOf(
  key: HeadKey,
  head: SnapshotTable,
  target: { table: TableName; columns: Set<string> },
  asking: Asking
): { columns: KeyColumn[] } | { unasked: Unasked } {
  // Why the question is not asked, with its words
  const unasked = (reason: Unasked['reason'], problem: Words) => ({ unasked: { reason, problem } });

  // 1. Each column by its name on the target: the head's name walked back through a rename. A
  // column the change adds is new, though the target has a column of its name when the change drops
  // or renames that one; one the change gives another type or another generation expression holds
  // other values after it than the target's rows do, which a count of them would not be of
  const names: { head: string; target: string }[] = [];
  for (const attnum of key.attnums) {
    const column = head.columns.find((held) => held.attnum === attnum);
    if (column === undefined) {
      return unasked('not_same', say`${asName(key.name)} has a column the head does not hold`);
    }
    const here = columnKey(head, column.name);
    const renamed = asking.renames.columns.get(here);
    const name = renamed ?? column.name;
    if (asking.renames.newColumns.has(here) || !target.columns.has(name)) {
      return unasked('new_column', say`${asName(column.name)} is new in this change`);
    }
    if (asking.renames.rewritten.has(here)) {
      return unasked('not_same', say`${asName(column.name)} is rewritten in this change`);
    }
    names.push({ head: column.name, target: name });
  }

  // 2. What the key's index keeps of each column, which a key whose trees are not there lacks
  const { keys } = key;
  if (
    keys === null ||
    keys.operatorClasses.length < names.length ||
    keys.collations.length < names.length
  ) {
    const what = say`the operator classes and collations of ${asName(key.name)}`;
    return unasked('not_same', say`${what} could not be read`);
  }

  // 3. Each column's operator class and collation, by the names the head's snapshot gives them; a
  // collation of 0 is a type that has none
  const columns: KeyColumn[] = [];
  for (const [at, name] of names.entries()) {
    const { identities } = asking.head;
    const operatorClass = namedOf(identities, 'operator-class', keys.operatorClasses[at] ?? 0);
    if (operatorClass === undefined) {
      const of = say`the operator class of ${asName(name.head)}`;
      return unasked('not_same', say`${of} could not be named`);
    }
    const collationId = keys.collations[at] ?? 0;
    const collation = collationId === 0 ? null : namedOf(identities, 'collation', collationId);
    if (collation === undefined) {
      return unasked('not_same', say`the collation of ${asName(name.head)} could not be named`);
    }
    columns.push({ column: name.target, operatorClass, collation });
  }
  return { columns };
}

// The question of a finding about a unique key the change adds, or undefined when the finding is
// none, or its table is one the target lacks, or its key is over an expression or has a condition,
// which this version does not count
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

  // 3. The key as the head holds it; one over an expression or with a condition is left out
  const key = head === undefined ? undefined : headKeyOf(named, head);
  if (key?.plain === false) return undefined;
  const asked = {
    finding: place,
    table: target.table,
    nameInTarget: target.moved,
    counted: 'duplicate' as const,
    key: named.name
  };
  if (head === undefined || key === undefined) {
    const problem = say`${asName(named.name)} is not in the head's snapshot`;
    return {
      ...asked,
      columns: [],
      nullsNotDistinct: false,
      unasked: { reason: 'not_same', problem }
    };
  }

  // 4. Its columns under the target's names, or why it is not asked
  const read = keyColumnsOf(key, head, target, asking);
  const { nullsNotDistinct } = key;
  return 'unasked' in read
    ? { ...asked, columns: [], nullsNotDistinct, unasked: read.unasked }
    : { ...asked, columns: read.columns, nullsNotDistinct, unasked: null };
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
 * | `unique-index-added` | the rows that share a value of the key (`duplicate`) |
 * | `constraint-added` of a unique key or a primary key | the rows that share a value of the key (`duplicate`), a key added `USING INDEX` or deferrable too |
 *
 * A key's columns are the head's (`head`): attnums of its table, named through its columns and
 * walked back through `column-renamed`, each with the operator class and the collation its index
 * keeps, named by the head's `identities`, and whether it counts NULLs as equal.
 *
 * **Asked with a reason, never counted** (`unasked`): a key over a column the change adds
 * (`new_column`: one the deployed commit's table lacks, or holds under that name only because the
 * change drops or renames the column that had it), a key over a column the change gives another
 * type or generation expression, whose rows hold other values after it (`not_same`), and a key
 * whose index the head's snapshot does not hold, or whose operator class or collation it could not
 * name (`not_same`).
 *
 * **Never asked:** any other finding, an exclusion constraint among them; a `NOT NULL` column that
 * is generated, as the rows it computes NULL for are another count; a key over an expression or
 * with a `WHERE` condition, in this version; and a finding about a table or column the deployed
 * commit's database does not have (a table the change adds, or a name the walk back does not find
 * in it).
 *
 * @param input - What the run has.
 * @param input.findings - The findings of the head's migrations, as the record holds them: a
 * question names its finding by its place in this list.
 * @param input.changes - The diff's changes from the deployed commit's database to the head's,
 * which the findings were made from, and which tell what was renamed, moved and added.
 * @param input.deployed - The snapshot of the database the deployed commit's migrations make.
 * @param input.head - The snapshot of the database the head's migrations make, which holds each
 * key the change adds.
 * @returns The questions, in the findings' order.
 */
export function questionsOf(input: {
  findings: readonly Finding[];
  changes: readonly Change[];
  deployed: Snapshot;
  head: Snapshot;
}): RowQuestion[] {
  // 1. What the change renamed, moved and added, and the columns each table of the deployed
  // commit's database has
  const asking: Asking = {
    renames: renamesOf(input.changes),
    held: new Map(
      input.deployed.tables.map((table) => [
        tableKey(table),
        new Set(table.columns.map((column) => column.name))
      ])
    ),
    head: input.head
  };

  // 2. Each finding's question, if it has one, by its place
  return input.findings.flatMap((finding, place) => {
    const question =
      nullQuestionOf(finding, place, asking) ?? duplicateQuestionOf(finding, place, asking);
    return question === undefined ? [] : [question];
  });
}
