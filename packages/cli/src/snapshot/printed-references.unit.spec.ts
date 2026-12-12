// `printedIdsOf`, `printedIdsOfConstraint`, `printedReferencesFrom` and `readPrintedReferences` on
// hand-made trees and rows: which ids an index's printed keys and a constraint's printed check and
// equality refer to, how the rows become references in their order, and the one statement the
// read makes of a client that answers from rows made by hand, its answer put on every index,
// every index behind a constraint and every constraint (as of 2026-12-12)

import { describe, expect, test } from 'bun:test';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { tableOf } from '../review/sql.fixtures.ts';
import type { PrintedReferenceRow } from './catalog.ts';
import { emptyIdentities } from './identities.ts';
import {
  printedIdsOf,
  printedIdsOfConstraint,
  printedReferencesFrom,
  readPrintedReferences
} from './printed-references.ts';
import {
  listedIds,
  NO_TREES,
  PLAIN_BACKING,
  REGCLASS_PG_CLASS,
  storedTreeOf
} from './stored.fixtures.ts';
import type { ConstraintTrees, IndexKeys, IndexTrees, PrintedIds } from './types.ts';

// The table of nodes of PostgreSQL 16, which the texts below are written for
const FIELDS = nodeFieldsOf(16);

// The key `lower(email)` over a text column, as PostgreSQL 16 stores an index's expressions
const LOWER_EMAIL =
  '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 ' +
  ':funccollid 100 :inputcollid 100 :args ({VAR :varno 1 :varattno 1 :vartype 25 :vartypmod -1 ' +
  ':varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 :location -1}) ' +
  ':location -1})';

// The condition `a > 5` over an integer column
const A_GREATER_THAN_5 =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 ' +
  ':args ({VAR :varno 1 :varattno 2 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) ' +
  ':varlevelsup 0 :varnosyn 1 :varattnosyn 2 :location -1} {CONST :consttype 23 :consttypmod -1 ' +
  ':constcollid 0 :constlen 4 :constbyval true :constisnull false :location -1 :constvalue 4 ' +
  '[ 5 0 0 0 0 0 0 0 ]}) :location -1}';

// The keys of an index with the fields a test doesn't care about at their plain values: one key
// column of no collation, no expression and no condition, unless the test sets them
function keysOf(rest: Partial<IndexKeys> = {}): IndexKeys {
  return {
    operatorClasses: [0],
    collations: [0],
    keyOptions: [0],
    classOptions: [[]],
    expressions: null,
    predicate: null,
    ...rest
  };
}

// A row of the answer with a signature made of its schema and name, and no candidate, unless the
// test sets them
function row(
  catalog: string,
  oid: number,
  name: string,
  rest: Partial<PrintedReferenceRow> = {}
): PrintedReferenceRow {
  return {
    catalog,
    oid,
    schema: 'pg_catalog',
    name,
    signature: `pg_catalog.${name}`,
    candidates: null,
    ...rest
  };
}

// The rows that name `lower(text)`, `>` of two integers, the types and the default collation
const ROWS: PrintedReferenceRow[] = [
  row('function', 870, 'lower', {
    signature: 'pg_catalog.lower(text)',
    candidates: ['pg_catalog.lower(text)', 'pg_catalog.lower(anyrange)']
  }),
  row('operator', 521, '>', {
    signature: 'pg_catalog.>(integer,integer)',
    candidates: ['pg_catalog.>(integer,integer)', 'pg_catalog.>(bigint,bigint)']
  }),
  row('type', 25, 'text'),
  row('type', 16, 'bool'),
  row('type', 23, 'int4'),
  row('collation', 100, 'default', { signature: 'pg_catalog."default"' })
];

// The ids given as sets, the catalogs not given empty
function idsOf(given: Partial<Record<keyof PrintedIds, number[]>>): PrintedIds {
  return {
    function: new Set(given.function),
    operator: new Set(given.operator),
    type: new Set(given.type),
    collation: new Set(given.collation)
  };
}

describe('printedIdsOf', () => {
  test('lists the functions, operators, types and collations of the expressions and the condition', () => {
    const keys = keysOf({
      expressions: storedTreeOf(LOWER_EMAIL),
      predicate: storedTreeOf(A_GREATER_THAN_5)
    });

    expect(listedIds(printedIdsOf(keys, FIELDS, 'little', emptyIdentities()))).toEqual({
      function: [870],
      operator: [521],
      type: [16, 23, 25],
      collation: [100]
    });
  });

  test('lists the collation of each key column, but the 0 of a key with none', () => {
    const keys = keysOf({ collations: [0, 950, 100] });

    expect(listedIds(printedIdsOf(keys, FIELDS, 'little', emptyIdentities()))).toEqual({
      collation: [100, 950]
    });
  });

  test('leaves out the ids of a catalog no print refers to', () => {
    const keys = keysOf({ predicate: storedTreeOf(REGCLASS_PG_CLASS) });

    expect(listedIds(printedIdsOf(keys, FIELDS, 'little', emptyIdentities()))).toEqual({
      type: [2205]
    });
  });

  test('finds nothing in a tree that could not be read, nor with no table of nodes', () => {
    const unread = keysOf({ expressions: { problem: 'unread' } });
    const unknown = keysOf({ expressions: storedTreeOf(LOWER_EMAIL) });

    expect([
      listedIds(printedIdsOf(unread, FIELDS, 'little', emptyIdentities())),
      listedIds(printedIdsOf(unknown, undefined, 'little', emptyIdentities()))
    ]).toEqual([{}, {}]);
  });
});

describe('printedReferencesFrom', () => {
  const referencesOf = printedReferencesFrom(ROWS);

  test('lists each id by catalog, then by signature in byte order, its candidates sorted', () => {
    const found = referencesOf(
      idsOf({ function: [870], operator: [521], type: [25, 16, 23], collation: [100] })
    );

    expect(found).toEqual([
      {
        catalog: 'function',
        schema: 'pg_catalog',
        name: 'lower',
        signature: 'pg_catalog.lower(text)',
        candidates: ['pg_catalog.lower(anyrange)', 'pg_catalog.lower(text)']
      },
      {
        catalog: 'operator',
        schema: 'pg_catalog',
        name: '>',
        signature: 'pg_catalog.>(integer,integer)',
        candidates: ['pg_catalog.>(bigint,bigint)', 'pg_catalog.>(integer,integer)']
      },
      {
        catalog: 'type',
        schema: 'pg_catalog',
        name: 'bool',
        signature: 'pg_catalog.bool',
        candidates: null
      },
      {
        catalog: 'type',
        schema: 'pg_catalog',
        name: 'int4',
        signature: 'pg_catalog.int4',
        candidates: null
      },
      {
        catalog: 'type',
        schema: 'pg_catalog',
        name: 'text',
        signature: 'pg_catalog.text',
        candidates: null
      },
      {
        catalog: 'collation',
        schema: 'pg_catalog',
        name: 'default',
        signature: 'pg_catalog."default"',
        candidates: null
      }
    ]);
  });

  test('lists only the ids of the index, never another index’s', () => {
    expect(referencesOf(idsOf({ type: [23] })).map((found) => found.signature)).toEqual([
      'pg_catalog.int4'
    ]);
  });

  test('looks an id up in its own catalog only', () => {
    // 100 names a collation, and no type
    expect(referencesOf(idsOf({ type: [100] }))).toEqual([]);
  });

  test('leaves out an id no row names, and a row of a catalog the statement does not write', () => {
    const odd = printedReferencesFrom([row('relation', 1259, 'pg_class')]);

    expect([referencesOf(idsOf({ function: [999] })), odd(idsOf({ type: [1259] }))]).toEqual([
      [],
      []
    ]);
  });

  // The interface types the oid as a number, which pg may not give; the assignment is how a test
  // hands over a string without a cast
  test('finds a row whose oid pg typed as a string', () => {
    const typedAsString = Object.assign(row('type', 25, 'text'), { oid: '25' });

    expect(printedReferencesFrom([typedAsString])(idsOf({ type: [25] }))).toEqual([
      {
        catalog: 'type',
        schema: 'pg_catalog',
        name: 'text',
        signature: 'pg_catalog.text',
        candidates: null
      }
    ]);
  });

  test('lists an object an extension owns by the schema it lives in', () => {
    const similarity = row('function', 9001, 'similarity', {
      schema: 'ext',
      signature: 'ext.similarity(text,text)',
      candidates: ['ext.similarity(text,text)']
    });

    expect(printedReferencesFrom([similarity])(idsOf({ function: [9001] }))).toEqual([
      {
        catalog: 'function',
        schema: 'ext',
        name: 'similarity',
        signature: 'ext.similarity(text,text)',
        candidates: ['ext.similarity(text,text)']
      }
    ]);
  });
});

// A client that answers the statement with the rows it holds for the ids it asks about, and keeps
// what each statement asked
function clientHolding(rows: PrintedReferenceRow[]) {
  const asked: number[][][] = [];
  return {
    asked,
    query: (_statement: string, parameters: number[][]) => {
      asked.push(parameters);
      const ids = new Set(parameters.flat());
      return Promise.resolve({ rows: rows.filter((one) => ids.has(Number(one.oid))) });
    }
  };
}

// An index of a table with the keys given and nothing printed or referred to yet
function indexWith(name: string, keys: IndexKeys): IndexTrees {
  return { ...keys, name, printed: { keys: [null], predicate: null, references: [] } };
}

// A constraint of a table with the trees given and nothing printed or referred to yet
function constraintWith(name: string, rest: Partial<ConstraintTrees> = {}): ConstraintTrees {
  return {
    name,
    period: false,
    check: null,
    referencedColumns: [],
    backing: null,
    primaryForeignEquality: [],
    primaryEquality: [],
    foreignEquality: [],
    exclusion: [],
    printed: { check: null, equality: [], references: [] },
    ...rest
  };
}

describe('printedIdsOfConstraint', () => {
  test('lists the functions, operators, types and collations of a check’s tree', () => {
    const trees = constraintWith('ck', { check: storedTreeOf(A_GREATER_THAN_5) });

    expect(listedIds(printedIdsOfConstraint(trees, FIELDS, 'little', emptyIdentities()))).toEqual({
      operator: [521],
      type: [16, 23]
    });
  });

  test('lists the equality operator of each key column of a foreign key, but the 0 of none', () => {
    const trees = constraintWith('fk', { primaryForeignEquality: [96, 0, 1752] });

    expect(listedIds(printedIdsOfConstraint(trees, FIELDS, 'little', emptyIdentities()))).toEqual({
      operator: [96, 1752]
    });
  });

  test('finds nothing in a check that could not be read, nor with no table of nodes', () => {
    const unread = constraintWith('ck', { check: { problem: 'unread' } });
    const unknown = constraintWith('ck', { check: storedTreeOf(A_GREATER_THAN_5) });

    expect([
      listedIds(printedIdsOfConstraint(unread, FIELDS, 'little', emptyIdentities())),
      listedIds(printedIdsOfConstraint(unknown, undefined, 'little', emptyIdentities()))
    ]).toEqual([{}, {}]);
  });
});

describe('readPrintedReferences', () => {
  test('puts the references of a check and of a foreign key’s equality on its constraint, in the same statement as the indexes’', async () => {
    const client = clientHolding([
      ...ROWS,
      row('operator', 96, '=', {
        signature: 'pg_catalog.=(bigint,integer)',
        candidates: ['pg_catalog.=(bigint,integer)']
      })
    ]);
    const lowered = indexWith('lowered', keysOf({ expressions: storedTreeOf(LOWER_EMAIL) }));
    const checked = constraintWith('ck', {
      check: storedTreeOf(A_GREATER_THAN_5),
      printed: { check: 'a > 5', equality: [], references: [] }
    });
    const foreign = constraintWith('fk', {
      primaryForeignEquality: [96],
      printed: {
        check: null,
        equality: [
          {
            referenced: 'bigint',
            referencing: 'integer',
            operator: { schema: 'pg_catalog', name: '=' }
          }
        ],
        references: []
      }
    });
    const table = tableOf(1, 't', [], {
      trees: { ...NO_TREES, indexes: [lowered], constraints: [checked, foreign] }
    });

    const [read] = await readPrintedReferences(
      client,
      [table],
      FIELDS,
      'little',
      emptyIdentities()
    );

    expect([
      client.asked.map((parameters) => parameters.map((ids) => ids.toSorted((a, b) => a - b))),
      read?.trees.constraints.map(({ printed }) => [
        printed.check,
        printed.equality,
        printed.references.map((one) => one.signature)
      ])
    ]).toEqual([
      [[[870], [96, 521], [16, 23, 25], [100]]],
      [
        ['a > 5', [], ['pg_catalog.>(integer,integer)', 'pg_catalog.bool', 'pg_catalog.int4']],
        [
          null,
          [
            {
              referenced: 'bigint',
              referencing: 'integer',
              operator: { schema: 'pg_catalog', name: '=' }
            }
          ],
          ['pg_catalog.=(bigint,integer)']
        ]
      ]
    ]);
  });

  test('sends one statement for a snapshot whose indexes refer to nothing, an empty list for each catalog', async () => {
    const client = clientHolding([]);

    const tables = await readPrintedReferences(
      client,
      [tableOf(1, 't')],
      FIELDS,
      'little',
      emptyIdentities()
    );

    expect([client.asked, tables.map((table) => table.trees)]).toEqual([
      [[[], [], [], []]],
      [NO_TREES]
    ]);
  });

  test('names every index’s ids in one statement, the catalogs in their order, and puts each index’s own on it', async () => {
    const client = clientHolding(ROWS);
    const lowered = indexWith('lowered', keysOf({ expressions: storedTreeOf(LOWER_EMAIL) }));
    const partial = indexWith('partial', keysOf({ predicate: storedTreeOf(A_GREATER_THAN_5) }));
    const tables = [
      tableOf(1, 't', [], { trees: { ...NO_TREES, indexes: [lowered] } }),
      tableOf(2, 'u', [], { trees: { ...NO_TREES, indexes: [partial] } })
    ];

    const read = await readPrintedReferences(client, tables, FIELDS, 'little', emptyIdentities());

    expect([
      client.asked.map((parameters) => parameters.map((ids) => ids.toSorted((a, b) => a - b))),
      read.map((table) =>
        table.trees.indexes.map((index) => index.printed.references.map((one) => one.signature))
      )
    ]).toEqual([
      [[[870], [521], [16, 23, 25], [100]]],
      [
        [['pg_catalog.lower(text)', 'pg_catalog.text', 'pg_catalog."default"']],
        [['pg_catalog.>(integer,integer)', 'pg_catalog.bool', 'pg_catalog.int4']]
      ]
    ]);
  });

  test('puts the references of the index behind a constraint on it, and leaves a constraint with none as it is', async () => {
    const client = clientHolding(ROWS);
    const backing = { ...PLAIN_BACKING, collations: [100] };
    const keyed = constraintWith('k', { backing });
    const checked = constraintWith('c');
    const table = tableOf(1, 't', [], { trees: { ...NO_TREES, constraints: [keyed, checked] } });

    const [read] = await readPrintedReferences(
      client,
      [table],
      FIELDS,
      'little',
      emptyIdentities()
    );

    expect(read?.trees.constraints).toEqual([
      {
        ...keyed,
        backing: {
          ...backing,
          printed: {
            keys: [],
            predicate: null,
            references: [
              {
                catalog: 'collation',
                schema: 'pg_catalog',
                name: 'default',
                signature: 'pg_catalog."default"',
                candidates: null
              }
            ]
          }
        }
      },
      checked
    ]);
  });

  test('keeps the printed keys and condition, and every other part of the table, as they were', async () => {
    const client = clientHolding(ROWS);
    const index = {
      ...indexWith('i', keysOf({ collations: [100] })),
      printed: { keys: ['lower(email)'], predicate: 'a > 5', references: [] }
    };
    const table = tableOf(1, 't', [], { trees: { ...NO_TREES, indexes: [index] } });

    const [read] = await readPrintedReferences(
      client,
      [table],
      FIELDS,
      'little',
      emptyIdentities()
    );

    expect(read).toEqual({
      ...table,
      trees: {
        ...table.trees,
        indexes: [
          {
            ...index,
            printed: {
              keys: ['lower(email)'],
              predicate: 'a > 5',
              references: [
                {
                  catalog: 'collation',
                  schema: 'pg_catalog',
                  name: 'default',
                  signature: 'pg_catalog."default"',
                  candidates: null
                }
              ]
            }
          }
        ]
      }
    });
  });
});
