// `labelColumnsSql` and `labelColumnsOf` (as of 2026-12-18): the one query that asks the catalog
// for the columns that hold the types of the questions, pinned to the catalog's own names and made
// of the questions' types and nothing else, and what the rows it gives are read as: a column with
// every field, the rights, a partition and its root, the estimate of rows (`-1` for none), a type
// no column holds, a type the catalog does not find, and a row that is not what the query gives,
// which no question may then be counted on. The columns the target really has, held against
// PostgreSQL, are in `count.integration.spec.ts`

import { describe, expect, test } from 'bun:test';

import { PIN_SEARCH_PATH } from './constants.ts';
import {
  LABEL_COLUMNS_NOT_UNDERSTOOD,
  type LabelColumns,
  labelColumnsOf,
  labelColumnsSql
} from './label-columns.ts';
import { labelled } from './rows.fixtures.ts';

// A row of the query for a column of `public.orders`, the plain `status`, readable and not secured,
// unless the parts say otherwise
function columnRow(parts: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    finding: 0,
    type_found: true,
    table_namespace: 'public',
    table_name: 'orders',
    column_name: 'status',
    kind: 'plain',
    is_array: false,
    root_namespace: 'public',
    root_name: 'orders',
    is_partition: false,
    detach_pending: false,
    can_use_schema: true,
    can_read: true,
    row_security: false,
    tuples: 120,
    ...parts
  };
}

// The names of the columns an answer holds, none for an answer that failed
function namesOf(answer: LabelColumns | undefined): string[] {
  return answer?.found === 'columns' ? answer.columns.map(({ column }) => column) : [];
}

// The row of a question whose type no column holds
const NO_COLUMN = { finding: 0, type_found: true, table_namespace: null };

describe('labelColumnsSql', () => {
  test('pins the search path first and asks for the question’s type by schema and name', () => {
    const sql = labelColumnsSql([labelled(0, 'order_status', 'cancelled', [])]);

    expect(sql.startsWith(PIN_SEARCH_PATH)).toBe(true);
    expect(sql).toContain("E'public'");
    expect(sql).toContain("E'order_status'");
  });

  test('writes a name that needs escaping as an escape string, never as part of the statement', () => {
    const sql = labelColumnsSql([labelled(0, "it's", 'x', [])]);

    expect(sql).toContain("E'it''s'");
  });

  test('asks for every question in the one statement', () => {
    const sql = labelColumnsSql([labelled(0, 'a_type', 'x', []), labelled(1, 'b_type', 'y', [])]);

    expect(sql).toContain("E'a_type'");
    expect(sql).toContain("E'b_type'");
  });

  test('refuses to ask nothing', () => {
    expect(() => labelColumnsSql([])).toThrow('needs at least one question');
  });
});

describe('labelColumnsOf', () => {
  const asked = [labelled(0, 'order_status', 'cancelled', [])];

  test('reads a row as the column of the question it is for, with every field', () => {
    const answer = labelColumnsOf(asked, [
      columnRow({
        kind: 'composite',
        is_array: true,
        root_name: 'events',
        is_partition: true,
        detach_pending: true,
        tuples: 7
      })
    ]);

    expect(answer.get(0)).toEqual({
      found: 'columns',
      typeFound: true,
      columns: [
        {
          table: { namespace: 'public', name: 'orders' },
          column: 'status',
          kind: 'composite',
          array: true,
          root: { namespace: 'public', name: 'events' },
          partition: true,
          pending: true,
          readable: true,
          rowSecurity: false,
          tuples: 7
        }
      ]
    });
  });

  test('says a column is unreadable when the role has no use of the schema or no right on it', () => {
    const answer = labelColumnsOf(asked, [
      columnRow({ column_name: 'a', can_use_schema: false }),
      columnRow({ column_name: 'b', can_read: false }),
      columnRow({ column_name: 'c' })
    ]);
    const columns = answer.get(0);

    expect(columns?.found === 'columns' && columns.columns.map(({ readable }) => readable)).toEqual(
      [false, false, true]
    );
  });

  test('gives no estimate for a table never analyzed', () => {
    const columns = labelColumnsOf(asked, [columnRow({ tuples: -1 })]).get(0);

    expect(columns?.found === 'columns' && columns.columns[0]?.tuples).toBeNull();
  });

  test('gives a type no column holds no column, and says whether the target has the type', () => {
    expect(labelColumnsOf(asked, [NO_COLUMN]).get(0)).toEqual({
      found: 'columns',
      typeFound: true,
      columns: []
    });
    expect(labelColumnsOf(asked, [{ ...NO_COLUMN, type_found: false }]).get(0)).toEqual({
      found: 'columns',
      typeFound: false,
      columns: []
    });
  });

  test('keeps each question’s columns apart', () => {
    const two = [labelled(0, 'a_type', 'x', []), labelled(1, 'b_type', 'y', [])];

    const answer = labelColumnsOf(two, [
      columnRow({ finding: 0, column_name: 'one' }),
      columnRow({ finding: 1, column_name: 'two' }),
      columnRow({ finding: 1, column_name: 'three' })
    ]);

    expect([0, 1].map((finding) => namesOf(answer.get(finding)))).toEqual([
      ['one'],
      ['two', 'three']
    ]);
  });

  test.each([
    ['a finding that is no number', { finding: '0' }],
    ['a name that is no text', { table_name: 1 }],
    ['a kind the query never gives', { kind: 'enum' }],
    ['a right that is no boolean', { can_read: 't' }],
    ['an estimate that is no number', { tuples: '120' }]
  ])('fails every question for %s, as it cannot be told from a column left out', (_, parts) => {
    const answer = labelColumnsOf(asked, [columnRow(parts)]);

    expect(answer.get(0)).toEqual({ found: 'failed', problem: LABEL_COLUMNS_NOT_UNDERSTOOD });
  });
});
