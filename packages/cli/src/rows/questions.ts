// What the target's rows are asked: one question for each finding a count can settle, under the
// names the target has. Pure: nothing here connects (as of 2026-12-10)

import type { Change, ColumnAdded, ColumnChanged, TableName } from '../diff/types.ts';
import type { Finding, TableFinding } from '../findings/types.ts';
import type { Snapshot } from '../snapshot/types.ts';
import type { RowQuestion } from './types.ts';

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
// none of; and the target's names for the columns the change renamed, by the table's later name and
// the column's
interface Renames {
  tables: Map<string, TableName>;
  added: Set<string>;
  columns: Map<string, string>;
}

// The renames and additions among the changes: a table renamed or moved is told by its two names,
// a column renamed by its table's later name and its two
function renamesOf(changes: readonly Change[]): Renames {
  const renames: Renames = { tables: new Map(), added: new Set(), columns: new Map() };
  for (const change of changes) {
    if (change.type === 'table-renamed' || change.type === 'table-moved') {
      renames.tables.set(tableKey(change.after), change.before);
    } else if (change.type === 'table-added') {
      renames.added.add(tableKey(change.table));
    } else if (change.type === 'column-renamed') {
      renames.columns.set(columnKey(change.table, change.after), change.before);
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

// The question of one finding, or undefined when the finding is none a count settles, or what it
// names the target does not have; `held` is the names of each table's columns in the database the
// deployed commit's migrations make, by the table's key
function questionOf(
  finding: Finding,
  place: number,
  renames: Renames,
  held: ReadonlyMap<string, Set<string>>
): RowQuestion | undefined {
  // 1. Only a NOT NULL added or validated is counted in this version, and one that a column's
  // change gives: the NULLs of a column kept, or the rows of a table a column is added to
  if (finding.code !== 'not-null-added' && finding.code !== 'not-null-validated') return undefined;
  const change = columnChangeOf(finding);
  if (finding.column === null || change === undefined) return undefined;

  // 2. A generated column is told by what it computes, which is counted once expressions are
  if (isGenerated(finding, change)) return undefined;

  // 3. The table by the name the target has: the earlier name of one renamed or moved. A table the
  // change adds is not there at all, and neither is any the deployed commit's database lacks
  const later = tableKey(finding.table);
  if (renames.added.has(later)) return undefined;
  const moved = renames.tables.get(later);
  const table = moved ?? finding.table;
  const columns = held.get(tableKey(table));
  if (columns === undefined) return undefined;

  // 4. A column added is counted as the table's rows, as every row would hold NULL in it
  if (change.type === 'column-added') {
    if (finding.code !== 'not-null-added') return undefined;
    const name = `${table.namespace}.${table.name}`;
    return {
      finding: place,
      table,
      column: null,
      counted: 'all',
      nameInTarget: moved === undefined ? null : name
    };
  }

  // 5. A column kept is counted by the name the target has, which is the earlier one when the
  // change renames it; one the target lacks is not counted
  const renamed = renames.columns.get(columnKey(finding.table, finding.column));
  const column = renamed ?? finding.column;
  if (!columns.has(column)) return undefined;
  return {
    finding: place,
    table,
    column,
    counted: 'null',
    nameInTarget:
      moved === undefined && renamed === undefined
        ? null
        : `${table.namespace}.${table.name}.${column}`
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
 *
 * **Never asked:** any other finding; a `NOT NULL` column that is generated, as the rows it
 * computes NULL for are another count; and a finding about a table or column the deployed commit's
 * database does not have (a table the change adds, or a name the walk back does not find in it).
 *
 * @param input - What the run has.
 * @param input.findings - The findings of the head's migrations, as the record holds them: a
 * question names its finding by its place in this list.
 * @param input.changes - The diff's changes from the deployed commit's database to the head's,
 * which the findings were made from, and which tell what was renamed, moved and added.
 * @param input.deployed - The snapshot of the database the deployed commit's migrations make.
 * @returns The questions, in the findings' order.
 */
export function questionsOf(input: {
  findings: readonly Finding[];
  changes: readonly Change[];
  deployed: Snapshot;
}): RowQuestion[] {
  // 1. What the change renamed, moved and added, and the columns each table of the deployed
  // commit's database has
  const renames = renamesOf(input.changes);
  const held = new Map(
    input.deployed.tables.map((table) => [
      tableKey(table),
      new Set(table.columns.map((column) => column.name))
    ])
  );

  // 2. Each finding's question, if it has one, by its place
  return input.findings.flatMap((finding, place) => {
    const question = questionOf(finding, place, renames, held);
    return question === undefined ? [] : [question];
  });
}
