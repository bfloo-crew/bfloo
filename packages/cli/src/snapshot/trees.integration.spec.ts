// What a snapshot reads of the stored trees of a real server, on every PostgreSQL major: the byte
// order, the trees of a default, a generated column, a check, an index and a partition, the
// identities that name the ids in them (an extension's function against a person's of the same
// name, a built-in, an array of an extension's type through its element, an enum label, an
// operator by its argument types, an operator class by its access method), the constants decoded
// from the bytes the server wrote (an object id, an enum, an array, a range, a multirange, a
// composite with a dropped attribute) and an id the database does not have (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  forMajor,
  freshDatabase,
  type PostgresMajor
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { normalizeTree } from '../lib/node-tree/normalize.ts';
import type {
  Catalog,
  DatumPart,
  KeyResult,
  NodeValue,
  Normalized
} from '../lib/node-tree/types.ts';
import { tableOf } from '../review/sql.fixtures.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { readByteOrder } from './byte-order.ts';
import {
  ACL_ITEM_TYPE,
  ANONYMOUS_RECORD_TYPE,
  BYTE_ORDER_PROBE,
  ID_HOLDING_TYPES,
  REGISTERED_TYPES
} from './constants.ts';
import { decodeDatum } from './datums.ts';
import { readIdentities, sourceOf } from './identities.ts';
import { treesByName } from './trees-by-name.ts';
import { readExpression, treeReaderOf } from './trees.ts';
import type {
  Identity,
  IdentityCatalog,
  IdentityResult,
  Snapshot,
  SnapshotTable,
  StoredTree,
  TypeKind
} from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// A table of a snapshot by its name, or the test fails because there is none
function tableNamed(snapshot: Snapshot, name: string): SnapshotTable {
  const found = snapshot.tables.find((table) => table.name === name);
  if (found === undefined) {
    throw new Error(`the snapshot has no table ${name}`);
  }
  return found;
}

// The default of a column as the snapshot stored it, or the test fails because it has none
function defaultOf(table: SnapshotTable, column: string): StoredTree {
  const found = treesByName(table).columns.get(column)?.default ?? null;
  if (found === null) {
    throw new Error(`the column ${column} has no default`);
  }
  return found;
}

// The generation expression of a column, or the test fails because it has none
function generatedOf(table: SnapshotTable, column: string): StoredTree {
  const found = treesByName(table).columns.get(column)?.generated ?? null;
  if (found === null) {
    throw new Error(`the column ${column} has no generation expression`);
  }
  return found;
}

// The check of a constraint, or the test fails because there is none
function checkOf(table: SnapshotTable, constraint: string): StoredTree {
  const found = treesByName(table).constraints.get(constraint)?.check ?? null;
  if (found === null) {
    throw new Error(`the constraint ${constraint} has no check`);
  }
  return found;
}

// The trees of an index by its name, or the test fails because there is no such index
function indexTreesOf(table: SnapshotTable, index: string) {
  const found = treesByName(table).indexes.get(index);
  if (found === undefined) {
    throw new Error(`the table has no index ${index}`);
  }
  return found;
}

// The tree a stored expression was read as, or the test fails with why it was not read
function treeOf(stored: StoredTree | null): NodeValue {
  if (stored === null) {
    throw new Error('the expression is none');
  }
  if ('problem' in stored) {
    throw new Error(stored.problem);
  }
  return stored.tree;
}

// The tags a stored expression's tree starts with: its node's, or each of the nodes of its list
function tagsOf(stored: StoredTree | null): string[] {
  const tree = treeOf(stored);
  if (tree.kind === 'node') {
    return [tree.tag];
  }
  if (tree.kind === 'list') {
    return tree.items.map((item) => (item.kind === 'node' ? item.tag : item.kind));
  }
  return [tree.kind];
}

// An id a tree holds, with the catalog its field says it is from
interface IdMet {
  /** The catalog of the id's field. */
  catalog: Catalog;
  /** The id as written. */
  id: number;
}

// What a walk of a tree met: the ids in its fields, in order, and its constants
interface Met {
  /** Every id in a field of a catalog. */
  ids: IdMet[];
  /** Every constant, as the walk hands it to a key. */
  constants: DatumPart[];
}

// Walks a stored expression with keys that record what they are asked, so a test can look up what
// the snapshot says of each
function metIn(stored: StoredTree | null, major: PostgresMajor): Met {
  // 1. The server's table of nodes, which the walk needs
  const fields = nodeFieldsOf(major);
  if (fields === undefined) {
    throw new Error(`there is no table of nodes for PostgreSQL ${major}`);
  }

  // 2. The walk, answering every key with nothing
  const met: Met = { ids: [], constants: [] };
  const nothing: KeyResult = { normalized: null };
  const walked = normalizeTree(treeOf(stored), fields, {
    id: (catalog, id) => {
      met.ids.push({ catalog, id });
      return nothing;
    },
    column: () => nothing,
    datum: (part) => {
      met.constants.push(part);
      return nothing;
    },
    fieldNumber: () => nothing,
    rowArguments: () => ({ all: true })
  });
  if ('problem' in walked) {
    throw new Error(walked.problem);
  }
  return met;
}

// What the snapshot says each id of a catalog in an expression is, in the order the tree holds
// them; the test fails for an id the snapshot never asked about
function resultsIn(
  snapshot: Snapshot,
  stored: StoredTree | null,
  catalog: IdentityCatalog,
  major: PostgresMajor
): IdentityResult[] {
  return metIn(stored, major)
    .ids.filter((met) => met.catalog === catalog && met.id !== 0)
    .map((met) => {
      const named = snapshot.identities.names[catalog].get(met.id);
      if (named === undefined) {
        throw new Error(`the snapshot never asked about the ${catalog} ${met.id}`);
      }
      return named;
    });
}

// The identity an id was named, or the test fails because it was not named
function identityOf(result: IdentityResult | undefined): Identity {
  if (result === undefined) {
    throw new Error('the id was never asked about');
  }
  if ('problem' in result) {
    throw new Error(result.problem);
  }
  return result.identity;
}

// The identities of the ids of a catalog in an expression, in order
function identitiesIn(
  snapshot: Snapshot,
  stored: StoredTree | null,
  catalog: IdentityCatalog,
  major: PostgresMajor
): Identity[] {
  return resultsIn(snapshot, stored, catalog, major).map((result) => identityOf(result));
}

// The identities of the functions of an expression that have the name given
function functionsNamed(
  snapshot: Snapshot,
  stored: StoredTree | null,
  major: PostgresMajor,
  name: string
): Identity[] {
  return identitiesIn(snapshot, stored, 'function', major).filter(
    (identity) => 'name' in identity && identity.name === name
  );
}

// What every constant of an expression reads as, from the bytes the server wrote, in order
function decodedIn(
  snapshot: Snapshot,
  stored: StoredTree | null,
  major: PostgresMajor
): KeyResult[] {
  const source = sourceOf(snapshot.byteOrder, snapshot.identities);
  return metIn(stored, major).constants.map((part) => decodeDatum(part, source));
}

// What the one constant of a column's default reads as, or the test fails with why it is not one
function constantOf(
  snapshot: Snapshot,
  table: string,
  column: string,
  major: PostgresMajor
): KeyResult {
  const [only, ...others] = decodedIn(
    snapshot,
    defaultOf(tableNamed(snapshot, table), column),
    major
  );
  if (only === undefined || others.length > 0) {
    throw new Error(`the default of ${column} does not hold one constant`);
  }
  return only;
}

// The value of a constant the snapshot read, or the test fails with why it could not be read
function valueOf(constant: KeyResult): unknown {
  if ('problem' in constant) {
    throw new Error(constant.problem);
  }
  const { normalized } = constant;
  if (typeof normalized !== 'object' || normalized === null || !('value' in normalized)) {
    throw new Error('the constant is no type and value');
  }
  return normalized.value;
}

// The type a constant the snapshot read has, or the test fails with why it could not be read
function typeOf(constant: KeyResult): unknown {
  if ('problem' in constant) {
    throw new Error(constant.problem);
  }
  const { normalized } = constant;
  if (typeof normalized !== 'object' || normalized === null || !('type' in normalized)) {
    throw new Error('the constant is no type and value');
  }
  return normalized.type;
}

// A function or an operator as one word: its name and the names of its argument types, `NONE` for
// the side a prefix operator lacks; a type is its name alone, any other identity its kind
function signatureOf(identity: Identity): string {
  if (identity.kind === 'type') {
    return identity.name;
  }
  if (!('name' in identity) || !('arguments' in identity)) {
    return identity.kind;
  }
  if (identity.arguments === null) {
    return identity.name;
  }
  const types = identity.arguments.map((argument) =>
    argument === null ? 'NONE' : signatureOf(argument)
  );
  return `${identity.name}(${types.join(', ')})`;
}

// The tree a text is read as by a major's reader, or the test fails because the text is none
function readTree(text: string, major: PostgresMajor): StoredTree {
  const read = readExpression(text, treeReaderOf(major));
  if (read === null) {
    throw new Error('the expression is none');
  }
  return read.tree;
}

// A table named `t` whose one column, `a`, has the default given, as a snapshot of it would have
function tableDefaulting(tree: StoredTree): SnapshotTable {
  return tableOf(1, 't', [], {
    trees: {
      columns: [{ name: 'a', default: tree, generated: null }],
      constraints: [],
      indexes: [],
      partition: { bound: null, key: null }
    }
  });
}

// The text the server stores of the check `ck`, in the database of a test
async function storedCheck(sql: Client): Promise<string> {
  const found = await sql.query<{ tree: string }>(
    `SELECT conbin::pg_catalog.text AS tree FROM pg_catalog.pg_constraint WHERE conname = 'ck'`
  );
  const [row] = found.rows;
  if (row === undefined) {
    throw new Error('the database has no check ck');
  }
  return row.tree;
}

// What a variable's review form holds after its `varlevelsup`, by the table of each major (written
// by hand from `fields.ts`, never read back from it): 15 has no `varnullingrels`, 16 and 17 have it
// last, and 18 adds `varreturningtype` after it. The positions of the variable, which the table
// leaves out, are no part of it
const VARIABLE_ENDING: Record<PostgresMajor, string> = {
  15: '',
  16: ',"varnullingrels":{"type":"bitmap","values":[]}',
  17: ',"varnullingrels":{"type":"bitmap","values":[]}',
  18: ',"varnullingrels":{"type":"bitmap","values":[]},"varreturningtype":"0"'
};

// The review form of a column of the table `t(a int, b varchar(5), c text)` written as a variable
// of the first range-table entry, by hand: the ids and the attribute number kept, the number
// fields as the words they are written with
function variableForm(
  connection: { major: PostgresMajor },
  column: { attnum: number; type: number; typeModifier: number; collation: number }
): string {
  return (
    `{"tag":"VAR","fields":{"varno":"1","varattno":${column.attnum},"vartype":${column.type},` +
    `"vartypmod":"${column.typeModifier}","varcollid":${column.collation},"varlevelsup":"0"` +
    `${forMajor(connection, VARIABLE_ENDING)}}}`
  );
}

// The review form of the column `a` of that table, an integer
function integerColumnForm(connection: { major: PostgresMajor }): string {
  return variableForm(connection, { attnum: 1, type: 23, typeModifier: -1, collation: 0 });
}

// The review form of an integer constant `n` below 128, which is passed by value: its bytes are the
// eight of the datum, the number first
function integerConstantForm(n: number): string {
  return (
    `{"tag":"CONST","fields":{"consttype":23,"consttypmod":"-1","constcollid":0,"constlen":"4",` +
    `"constvalue":[${n},0,0,0,0,0,0,0],"constisnull":"false","constbyval":"true"}}`
  );
}

// The review form of the empty text, whose four bytes are the length 4 shifted by two bits
const EMPTY_TEXT_FORM =
  '{"tag":"CONST","fields":{"consttype":25,"consttypmod":"-1","constcollid":100,"constlen":"-1",' +
  '"constvalue":[16,0,0,0],"constisnull":"false","constbyval":"false"}}';

// The snapshot's review form of the check of a constraint of the table `t` a test made, or the test
// fails because there is none
function checkReviewOf(table: SnapshotTable, constraint: string): string {
  const found = table.constraints.find((candidate) => candidate.name === constraint)?.checkStored;
  if (found === null || found === undefined) {
    throw new Error(`the constraint ${constraint} has no check`);
  }
  return found;
}

// A type of the schema `pg_catalog`, as an identity names it
function builtIn(name: string, typeKind: TypeKind = 'base'): Identity {
  return {
    kind: 'type',
    owner: { schema: 'pg_catalog' },
    name,
    typeKind,
    base: null
  };
}

// What a constant of a type that holds ids is refused with: the sentence, and the refusal that
// says the type that holds the ids, what they are, whether a name replaces them and the type of
// the whole value (`expect.objectContaining` for an identity a spec need not spell out)
function refusal(type: string, holds: string, byName: boolean, valueType: Normalized) {
  return {
    problem: `a value of the type ${type} is not read: it holds ${holds}, which mean nothing in another database`,
    refused: { type, holds, byName, valueType }
  };
}

// What a constant of the type `aclitem`, or an array of it, is refused with
function aclitemRefusal(valueType: Normalized) {
  return {
    problem: 'a constant of the type aclitem cannot be read',
    refused: { type: 'aclitem', holds: 'the ids of roles', byName: false, valueType }
  };
}

// An object an extension made, as an identity names it, of a kind that has no arguments, with the
// access method an operator class has
function ofExtension(
  kind: 'type' | 'operator-class',
  extension: string,
  name: string,
  accessMethod: string | null = null
): Identity {
  const owner = { extension };
  return kind === 'type'
    ? { kind, owner, name, typeKind: 'base', base: null }
    : { kind, owner, name, arguments: null, accessMethod };
}

// The catalog the id inside a constant of each registered type names, by the type's name: what
// `REGISTERED_TYPES` holds by the type's id
const CATALOG_OF_NAME = new Map<string, IdentityCatalog>([
  ['regproc', 'function'],
  ['regprocedure', 'function'],
  ['regoper', 'operator'],
  ['regoperator', 'operator'],
  ['regclass', 'relation'],
  ['regtype', 'type'],
  ['regconfig', 'text-search-configuration'],
  ['regdictionary', 'text-search-dictionary'],
  ['regnamespace', 'schema'],
  ['regrole', 'role'],
  ['regcollation', 'collation']
]);

// What a constant of an integer of four bytes holds
function integer(value: number) {
  return { bytes: [value, 0, 0, 0] };
}

// What a constant of an array of integers holding the values given, in one dimension, reads as
function integers(...values: number[]) {
  return {
    element: builtIn('int4'),
    dimensions: [values.length],
    lowerBounds: [1],
    elements: values.map((value) => integer(value))
  };
}

// What a constant of a text of the characters given reads as: their bytes
function characters(text: string) {
  return { bytes: [...new TextEncoder().encode(text)] };
}

// What a range of the bounds given reads as, the lower included and the upper not
function span(lower: unknown, upper: unknown) {
  return {
    empty: false,
    lower: { inclusive: true, value: lower },
    upper: { inclusive: false, value: upper }
  };
}

// The identity of the relation `pg_class`
const PG_CLASS_IDENTITY: Identity = {
  kind: 'relation',
  owner: { schema: 'pg_catalog' },
  name: 'pg_class',
  arguments: null,
  accessMethod: null
};

describePostgres(
  'the stored trees of a snapshot',
  () => {
    describe('the byte order', () => {
      test('is little in the snapshot, as every server the specs run on writes', async () => {
        const { connection } = await freshDatabase();

        const snapshot = await snapshotOf(connection);

        expect(snapshot.byteOrder).toBe('little');
      });

      test('is read from the stored rule of pg_roles by the statement the snapshot makes', async () => {
        const { sql } = await freshDatabase();

        const order = await readByteOrder(sql);

        expect(order).toBe('little');
      });
    });

    describe('the ids of the types the constants name', () => {
      test('are the ones the server has for the registered types, each of the catalog its name says', async () => {
        const { sql } = await freshDatabase();

        const registered = await sql.query<{ oid: number; name: string }>(
          `SELECT t.oid::pg_catalog.int8 AS oid, t.typname::pg_catalog.text AS name
          FROM pg_catalog.pg_type t
          WHERE t.typnamespace = 'pg_catalog'::pg_catalog.regnamespace AND t.typname LIKE 'reg%'
          ORDER BY t.oid`
        );

        expect(
          registered.rows.map((row) => [Number(row.oid), CATALOG_OF_NAME.get(row.name)])
        ).toEqual([...REGISTERED_TYPES]);
      });

      test('are the ones the server has for the probe’s text, the anonymous record and aclitem', async () => {
        const { sql } = await freshDatabase();

        const special = await sql.query<{ oid: number; name: string }>(
          `SELECT t.oid::pg_catalog.int8 AS oid, t.typname::pg_catalog.text AS name
          FROM pg_catalog.pg_type t
          WHERE t.typnamespace = 'pg_catalog'::pg_catalog.regnamespace
            AND t.typname IN ('aclitem', 'record', 'text') ORDER BY t.typname`
        );

        expect(special.rows.map((row) => [row.name, Number(row.oid)])).toEqual([
          ['aclitem', ACL_ITEM_TYPE],
          ['record', ANONYMOUS_RECORD_TYPE],
          ['text', BYTE_ORDER_PROBE.type]
        ]);
      });

      test('are the ones the server has for the types that hold ids, each under the name the constants table gives', async () => {
        const { sql } = await freshDatabase();

        const holding = await sql.query<{ oid: number; name: string }>(
          `SELECT t.oid::pg_catalog.int8 AS oid, t.typname::pg_catalog.text AS name
          FROM pg_catalog.pg_type t
          WHERE t.typnamespace = 'pg_catalog'::pg_catalog.regnamespace
            AND t.typname = ANY($1::pg_catalog.text[]) ORDER BY t.oid`,
          [[...ID_HOLDING_TYPES.values()].map((type) => type.name)]
        );

        expect(holding.rows.map((row) => [Number(row.oid), row.name])).toEqual(
          [...ID_HOLDING_TYPES].map(([id, type]) => [id, type.name])
        );
      });
    });

    describe('the trees of a table', () => {
      test('are read and parsed: a default, a generated column, a check, an expression index and a partial index', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int DEFAULT 5, b int GENERATED ALWAYS AS (a * 2) STORED,
          c text, CONSTRAINT ck CHECK (a > 0));
        CREATE INDEX t_expr ON t (lower(c));
        CREATE INDEX t_part ON t (a) WHERE a > 0`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect({
          default: tagsOf(defaultOf(table, 'a')),
          generated: tagsOf(generatedOf(table, 'b')),
          check: tagsOf(checkOf(table, 'ck')),
          expressions: tagsOf(indexTreesOf(table, 't_expr').expressions),
          predicate: tagsOf(indexTreesOf(table, 't_part').predicate)
        }).toEqual({
          default: ['CONST'],
          generated: ['OPEXPR'],
          check: ['OPEXPR'],
          expressions: ['FUNCEXPR'],
          predicate: ['OPEXPR']
        });
      });

      test('are none for what a table does not store', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, b int); CREATE INDEX t_ab ON t (a, b)');

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(table.trees).toEqual({
          columns: [
            { name: 'a', default: null, generated: null },
            { name: 'b', default: null, generated: null }
          ],
          constraints: [],
          indexes: [
            {
              name: 't_ab',
              expressions: null,
              predicate: null,
              operatorClasses: [expect.any(Number), expect.any(Number)],
              collations: [0, 0],
              keyOptions: [0, 0],
              classOptions: [[], []],
              printed: { keys: [null, null], predicate: null, references: [] }
            }
          ],
          partition: { bound: null, key: null }
        });
      });

      test('are read for a partition’s bound and a partitioned table’s key, whatever its strategy', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE ranged (k int, v text) PARTITION BY RANGE (k, lower(v));
        CREATE TABLE ranged_1 PARTITION OF ranged FOR VALUES FROM (1, 'a') TO (10, 'b');
        CREATE TABLE listed (k int) PARTITION BY LIST (k);
        CREATE TABLE listed_1 PARTITION OF listed FOR VALUES IN (1, 2);
        CREATE TABLE hashed (k int) PARTITION BY HASH (k);
        CREATE TABLE hashed_1 PARTITION OF hashed FOR VALUES WITH (MODULUS 2, REMAINDER 0)`);

        const snapshot = await snapshotOf(connection);
        const keys = ['ranged', 'listed', 'hashed'].map((name) => {
          const key = tableNamed(snapshot, name).trees.partition.key;
          return [key?.strategy, key?.columns, key?.operatorClasses.length];
        });

        expect([
          keys,
          tagsOf(tableNamed(snapshot, 'ranged').trees.partition.key?.expressions ?? null),
          ['ranged_1', 'listed_1', 'hashed_1'].map((name) =>
            tagsOf(tableNamed(snapshot, name).trees.partition.bound)
          )
        ]).toEqual([
          [
            ['range', [1, 0], 2],
            ['list', [1], 1],
            ['hash', [1], 1]
          ],
          ['FUNCEXPR'],
          [['PARTITIONBOUNDSPEC'], ['PARTITIONBOUNDSPEC'], ['PARTITIONBOUNDSPEC']]
        ]);
      });

      test('hold the constants of a partition’s bound, which are read as the values they hold', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE ranged (k int, v text) PARTITION BY RANGE (k, v);
        CREATE TABLE ranged_1 PARTITION OF ranged FOR VALUES FROM (1, 'a') TO (10, 'b')`);

        const snapshot = await snapshotOf(connection);
        const bound = tableNamed(snapshot, 'ranged_1').trees.partition.bound;

        expect(
          decodedIn(snapshot, bound, connection.major).map((constant) => valueOf(constant))
        ).toEqual([integer(1), { bytes: [97] }, integer(10), { bytes: [98] }]);
      });
    });

    // Each form below is written by hand from the rules of `fields.ts` (a node's fields in its
    // table's order, ids, attribute numbers and bytes kept, a position and how a cast was written
    // left out, a number the node writes plain kept as the word it is), never taken from a run, so
    // the walk is held to what it should give on each major, not to itself
    describe('the review form of a stored expression', () => {
      // The table the specs below check expressions of: an integer, a varchar(5) and a text
      const TABLE = 'CREATE TABLE t (a int, b varchar(5), c text)';

      test('of an operator on a column and a constant is its node with the ids and the constant’s bytes kept', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; ALTER TABLE t ADD CONSTRAINT ck CHECK (a > 0)`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(checkReviewOf(table, 'ck')).toBe(
          `{"tag":"OPEXPR","fields":{"opno":521,"opresulttype":16,"opretset":"false","opcollid":0,` +
            `"inputcollid":0,"args":[${integerColumnForm(connection)},${integerConstantForm(0)}]}}`
        );
      });

      test('of a function’s call is its node with the function’s and its result type’s ids, in a list for an index', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; CREATE INDEX t_lower ON t (lower(c))`);

        const table = tableNamed(await snapshotOf(connection), 't');
        const index = table.indexes.find((candidate) => candidate.name === 't_lower');

        expect(index?.expressionsStored).toBe(
          `[{"tag":"FUNCEXPR","fields":{"funcid":870,"funcresulttype":25,"funcretset":"false",` +
            `"funcvariadic":"false","funccollid":100,"inputcollid":100,"args":[` +
            `${variableForm(connection, { attnum: 3, type: 25, typeModifier: -1, collation: 100 })}]}}]`
        );
      });

      test('of a cast that only relabels is its node with the type and the collation, not how it was written', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; ALTER TABLE t ADD CONSTRAINT ck CHECK (b <> '')`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(checkReviewOf(table, 'ck')).toBe(
          `{"tag":"OPEXPR","fields":{"opno":531,"opresulttype":16,"opretset":"false","opcollid":0,` +
            `"inputcollid":100,"args":[{"tag":"RELABELTYPE","fields":{"arg":` +
            `${variableForm(connection, { attnum: 2, type: 1043, typeModifier: 9, collation: 100 })},` +
            `"resulttype":25,"resulttypmod":"-1","resultcollid":100}},${EMPTY_TEXT_FORM}]}}`
        );
      });

      test('of a cast through the text form is its node with the type and the collation, not how it was written', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; ALTER TABLE t ADD CONSTRAINT ck CHECK (a::text <> '')`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(checkReviewOf(table, 'ck')).toBe(
          `{"tag":"OPEXPR","fields":{"opno":531,"opresulttype":16,"opretset":"false","opcollid":0,` +
            `"inputcollid":100,"args":[{"tag":"COERCEVIAIO","fields":{"arg":` +
            `${integerColumnForm(connection)},"resulttype":25,"resultcollid":100}},` +
            `${EMPTY_TEXT_FORM}]}}`
        );
      });

      test('of an IN list is its operator and its array of constants, the operator’s derived ids left out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; ALTER TABLE t ADD CONSTRAINT ck CHECK (a IN (1, 2))`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(checkReviewOf(table, 'ck')).toBe(
          `{"tag":"SCALARARRAYOPEXPR","fields":{"opno":96,"useOr":"true","inputcollid":0,"args":[` +
            `${integerColumnForm(connection)},{"tag":"ARRAYEXPR","fields":{"array_typeid":1007,` +
            `"array_collid":0,"element_typeid":23,"elements":[${integerConstantForm(1)},` +
            `${integerConstantForm(2)}],"multidims":"false"}}]}}`
        );
      });

      test('of an AND is its words and its operands in order', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${TABLE}; ALTER TABLE t ADD CONSTRAINT ck CHECK (a > 0 AND a < 10)`);

        const table = tableNamed(await snapshotOf(connection), 't');

        expect(checkReviewOf(table, 'ck')).toBe(
          `{"tag":"BOOLEXPR","fields":{"boolop":"and","args":[` +
            `{"tag":"OPEXPR","fields":{"opno":521,"opresulttype":16,"opretset":"false","opcollid":0,` +
            `"inputcollid":0,"args":[${integerColumnForm(connection)},${integerConstantForm(0)}]}},` +
            `{"tag":"OPEXPR","fields":{"opno":97,"opresulttype":16,"opretset":"false","opcollid":0,` +
            `"inputcollid":0,"args":[${integerColumnForm(connection)},${integerConstantForm(10)}]}}` +
            `]}}`
        );
      });
    });

    describe('the identity of a function', () => {
      test('is told by its extension, never by the schema, and so from a person’s of the same name in another', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE SCHEMA other;
        CREATE FUNCTION other.similarity(text, text) RETURNS real LANGUAGE sql IMMUTABLE
          AS 'SELECT 1.0::real';
        CREATE TABLE t (c text,
          CONSTRAINT theirs CHECK (public.similarity(c, 'x') > 0.5),
          CONSTRAINT mine CHECK (other.similarity(c, 'x') > 0.5))`);
        const snapshot = await snapshotOf(connection);
        const table = tableNamed(snapshot, 't');

        const theirs = functionsNamed(
          snapshot,
          checkOf(table, 'theirs'),
          connection.major,
          'similarity'
        );
        const mine = functionsNamed(
          snapshot,
          checkOf(table, 'mine'),
          connection.major,
          'similarity'
        );

        expect([theirs, mine]).toEqual([
          [
            {
              kind: 'function',
              owner: { extension: 'pg_trgm' },
              name: 'similarity',
              arguments: [builtIn('text'), builtIn('text')],
              accessMethod: null
            }
          ],
          [
            {
              kind: 'function',
              owner: { schema: 'other' },
              name: 'similarity',
              arguments: [builtIn('text'), builtIn('text')],
              accessMethod: null
            }
          ]
        ]);
      });

      test('is the same in two databases that put the extension in two schemas', async () => {
        const first = await freshDatabase();
        await first.sql.query(`CREATE EXTENSION pg_trgm SCHEMA public;
        CREATE TABLE t (c text, CONSTRAINT ck CHECK (public.similarity(c, 'x') > 0.5))`);
        const second = await freshDatabase();
        await second.sql.query(`CREATE SCHEMA ext; CREATE EXTENSION pg_trgm SCHEMA ext;
        CREATE TABLE t (c text, CONSTRAINT ck CHECK (ext.similarity(c, 'x') > 0.5))`);
        const { major } = first.connection;

        const [inPublic, inExt] = await Promise.all(
          [first, second].map(async ({ connection }) => {
            const snapshot = await snapshotOf(connection);
            return functionsNamed(
              snapshot,
              checkOf(tableNamed(snapshot, 't'), 'ck'),
              major,
              'similarity'
            );
          })
        );

        expect(inPublic).toHaveLength(1);
        expect(inPublic).toEqual(inExt);
      });

      test('is the schema pg_catalog for a built-in one, with its argument types', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (c text); CREATE INDEX t_lower ON t (lower(c))');
        const snapshot = await snapshotOf(connection);

        const found = functionsNamed(
          snapshot,
          indexTreesOf(tableNamed(snapshot, 't'), 't_lower').expressions,
          connection.major,
          'lower'
        );

        expect(found).toEqual([
          {
            kind: 'function',
            owner: { schema: 'pg_catalog' },
            name: 'lower',
            arguments: [builtIn('text')],
            accessMethod: null
          }
        ]);
      });
    });

    describe('the identity of an operator', () => {
      test('is told by its argument types, a prefix operator’s missing side as none', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int,
          CONSTRAINT ck CHECK (a > 0 AND b::bigint > 0 AND -a < 0))`);
        const snapshot = await snapshotOf(connection);

        const operators = identitiesIn(
          snapshot,
          checkOf(tableNamed(snapshot, 't'), 'ck'),
          'operator',
          connection.major
        );

        expect(operators.map((identity) => signatureOf(identity))).toEqual([
          '>(int4, int4)',
          '>(int8, int4)',
          '<(int4, int4)',
          '-(NONE, int4)'
        ]);
        expect(operators[0]).toEqual({
          kind: 'operator',
          owner: { schema: 'pg_catalog' },
          name: '>',
          arguments: [builtIn('int4'), builtIn('int4')],
          accessMethod: null
        });
      });
    });

    describe('the identity of an operator class', () => {
      test('is told by its access method: int4_ops of btree and of hash are two, an extension’s one by its extension', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE EXTENSION pg_trgm;
        CREATE TABLE t (a int, c text);
        CREATE INDEX t_btree ON t (a);
        CREATE INDEX t_hash ON t USING hash (a);
        CREATE INDEX t_gin ON t USING gin (c gin_trgm_ops)`);
        const snapshot = await snapshotOf(connection);
        const table = tableNamed(snapshot, 't');

        const named = ['t_btree', 't_hash', 't_gin'].map((index) =>
          indexTreesOf(table, index).operatorClasses.map((id) =>
            identityOf(snapshot.identities.names['operator-class'].get(id))
          )
        );

        expect(named).toEqual([
          [
            {
              kind: 'operator-class',
              owner: { schema: 'pg_catalog' },
              name: 'int4_ops',
              arguments: null,
              accessMethod: 'btree'
            }
          ],
          [
            {
              kind: 'operator-class',
              owner: { schema: 'pg_catalog' },
              name: 'int4_ops',
              arguments: null,
              accessMethod: 'hash'
            }
          ],
          [ofExtension('operator-class', 'pg_trgm', 'gin_trgm_ops', 'gin')]
        ]);
      });
    });

    describe('the identity of an array type', () => {
      test('of an extension’s type is the array of the type, whoever the server says owns the array', async () => {
        const { connection, sql } = await freshDatabase();
        // PostgreSQL 15 and 16 record the array type of an extension's type as a member of the
        // extension, 17 and 18 do not (measured 2026-12-10); the element's identity is the same
        await sql.query(`CREATE SCHEMA extensions; CREATE EXTENSION citext SCHEMA extensions;
        CREATE TABLE t (a extensions.citext[] DEFAULT '{a,B}')`);
        const snapshot = await snapshotOf(connection);

        const types = identitiesIn(
          snapshot,
          defaultOf(tableNamed(snapshot, 't'), 'a'),
          'type',
          connection.major
        );

        expect(types).toEqual([{ kind: 'array', of: ofExtension('type', 'citext', 'citext') }]);
      });
    });

    describe('a constant', () => {
      test('of the types that hold an object id is read as the object, named outside the database', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (r regclass DEFAULT 'pg_class'::regclass,
          s regnamespace DEFAULT 'public'::regnamespace)`);
        const snapshot = await snapshotOf(connection);

        const [relation, schema] = ['r', 's'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([relation, schema]).toEqual([
          {
            object: {
              kind: 'relation',
              owner: { schema: 'pg_catalog' },
              name: 'pg_class',
              arguments: null,
              accessMethod: null
            }
          },
          { object: { kind: 'schema', name: 'public' } }
        ]);
      });

      test('of an enum type is read as its label, which names the label and its type', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');
        CREATE TABLE t (m mood DEFAULT 'ok')`);
        const snapshot = await snapshotOf(connection);
        const mood: Identity = {
          kind: 'type',
          owner: { schema: 'public' },
          name: 'mood',
          typeKind: 'enum',
          base: null
        };

        const constant = constantOf(snapshot, 't', 'm', connection.major);

        expect([typeOf(constant), valueOf(constant)]).toEqual([mood, { label: 'ok' }]);
        // The identities hold every label of the enum, as the first read brings them with the type
        expect([...snapshot.identities.names['enum-label'].values()]).toEqual(
          ['sad', 'ok', 'happy'].map((label) => ({
            identity: { kind: 'enum-label', type: mood, label }
          }))
        );
      });

      test('of an array is read by its element type, each element as the value it holds', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (i int[] DEFAULT '{1,2,3}', n int[] DEFAULT '{4,NULL}',
          m int[] DEFAULT '{{1,2},{3,4}}')`);
        const snapshot = await snapshotOf(connection);

        const [plainArray, withNull, matrix] = ['i', 'n', 'm'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([plainArray, withNull, matrix]).toEqual([
          {
            element: builtIn('int4'),
            dimensions: [3],
            lowerBounds: [1],
            elements: [integer(1), integer(2), integer(3)]
          },
          {
            element: builtIn('int4'),
            dimensions: [2],
            lowerBounds: [1],
            elements: [integer(4), null]
          },
          {
            element: builtIn('int4'),
            dimensions: [2, 2],
            lowerBounds: [1, 1],
            elements: [integer(1), integer(2), integer(3), integer(4)]
          }
        ]);
      });

      test('of an array of an extension’s type is read through its element, on every major', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE SCHEMA extensions; CREATE EXTENSION citext SCHEMA extensions;
        CREATE TABLE t (a extensions.citext[] DEFAULT '{a,B}')`);
        const snapshot = await snapshotOf(connection);

        const constant = constantOf(snapshot, 't', 'a', connection.major);

        expect([typeOf(constant), valueOf(constant)]).toEqual([
          { kind: 'array', of: ofExtension('type', 'citext', 'citext') },
          {
            element: ofExtension('type', 'citext', 'citext'),
            dimensions: [2],
            lowerBounds: [1],
            elements: [{ bytes: [97] }, { bytes: [66] }]
          }
        ]);
      });

      test('of a range is read as its bounds, open ones as none', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int4range DEFAULT '[1,10)', b int4range DEFAULT '(,5]',
          c int4range DEFAULT 'empty')`);
        const snapshot = await snapshotOf(connection);

        const [closed, unbounded, empty] = ['a', 'b', 'c'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([closed, unbounded, empty]).toEqual([
          {
            empty: false,
            lower: { inclusive: true, value: integer(1) },
            upper: { inclusive: false, value: integer(10) }
          },
          { empty: false, lower: null, upper: { inclusive: false, value: integer(6) } },
          { empty: true }
        ]);
      });

      test('of a multirange is read as its ranges, named through its range type', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (
          four int4multirange DEFAULT '{[1,3),[5,9)}',
          eight int8multirange DEFAULT '{[1,3),[5,9)}')`);
        const snapshot = await snapshotOf(connection);

        const four = constantOf(snapshot, 't', 'four', connection.major);
        const eight = constantOf(snapshot, 't', 'eight', connection.major);

        expect([typeOf(four), valueOf(four), typeOf(eight)]).toEqual([
          { kind: 'multirange', of: builtIn('int4range', 'range') },
          {
            ranges: [
              {
                empty: false,
                lower: { inclusive: true, value: integer(1) },
                upper: { inclusive: false, value: integer(3) }
              },
              {
                empty: false,
                lower: { inclusive: true, value: integer(5) },
                upper: { inclusive: false, value: integer(9) }
              }
            ]
          },
          { kind: 'multirange', of: builtIn('int8range', 'range') }
        ]);
        expect(valueOf(eight)).toEqual({
          ranges: [
            {
              empty: false,
              lower: { inclusive: true, value: { bytes: [1, 0, 0, 0, 0, 0, 0, 0] } },
              upper: { inclusive: false, value: { bytes: [3, 0, 0, 0, 0, 0, 0, 0] } }
            },
            {
              empty: false,
              lower: { inclusive: true, value: { bytes: [5, 0, 0, 0, 0, 0, 0, 0] } },
              upper: { inclusive: false, value: { bytes: [9, 0, 0, 0, 0, 0, 0, 0] } }
            }
          ]
        });
      });

      test('of a multirange is read as the value it holds, whichever way it was written', async () => {
        const { connection, sql } = await freshDatabase();
        // The server joins ranges that touch, and a timestamp is one point in time in any zone
        await sql.query(`CREATE TABLE t (
          joined int4multirange DEFAULT '{[1,3),[3,9)}', whole int4multirange DEFAULT '{[1,9)}',
          utc tstzmultirange DEFAULT '{[2024-01-01 00:00+00,2024-02-01 00:00+00)}',
          zoned tstzmultirange DEFAULT '{[2024-01-01 01:00+01,2024-02-01 01:00+01)}')`);
        const snapshot = await snapshotOf(connection);

        const [joined, whole, utc, zoned] = ['joined', 'whole', 'utc', 'zoned'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect(joined).toEqual(whole);
        expect(utc).toEqual(zoned);
        expect(utc).not.toEqual(whole);
      });

      test('of a multirange of numerics reads a bound as the numeric it is outside a multirange', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n numeric DEFAULT 1.5,
          m nummultirange DEFAULT '{[1.5,3),[5,9)}')`);
        const snapshot = await snapshotOf(connection);

        const single = valueOf(constantOf(snapshot, 't', 'n', connection.major));
        const multirange = valueOf(constantOf(snapshot, 't', 'm', connection.major));

        expect(multirange).toEqual({
          ranges: [
            {
              empty: false,
              lower: { inclusive: true, value: single },
              upper: { inclusive: false, value: { bytes: [0, 128, 3, 0] } }
            },
            {
              empty: false,
              lower: { inclusive: true, value: { bytes: [0, 128, 5, 0] } },
              upper: { inclusive: false, value: { bytes: [0, 128, 9, 0] } }
            }
          ]
        });
      });

      test('of a composite type is read by its attributes’ names, a dropped attribute shifting none', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE pair AS (a int, b text, c int);
        ALTER TYPE pair DROP ATTRIBUTE b;
        CREATE TABLE t (p pair DEFAULT '(1,2)')`);
        const snapshot = await snapshotOf(connection);

        const constant = constantOf(snapshot, 't', 'p', connection.major);

        expect(valueOf(constant)).toEqual({ fields: { a: integer(1), c: integer(2) } });
      });

      test('of a composite in a composite is read whole, though a tuple packs a small value with a one-byte header', async () => {
        const { connection, sql } = await freshDatabase();
        // The two defaults an audit found unread: the inner composite and the arrays inside packed
        await sql.query(`CREATE TYPE inr AS (a int[], b text);
        CREATE TYPE outr AS (x inr, y int[], z text);
        CREATE TABLE t (o outr DEFAULT '("(""{1,2}"",hi)","{3}",zz)', i inr DEFAULT '("{1}",x)')`);
        const snapshot = await snapshotOf(connection);

        const [outer, inner] = ['o', 'i'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([outer, inner]).toEqual([
          {
            fields: {
              x: { fields: { a: integers(1, 2), b: characters('hi') } },
              y: integers(3),
              z: characters('zz')
            }
          },
          { fields: { a: integers(1), b: characters('x') } }
        ]);
      });

      test('of a composite holding a range, an array and a text packed small is read by each attribute', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE textspan AS RANGE (subtype = text);
        CREATE TYPE spans AS (r int4range, t textspan, a int[], s text);
        CREATE TABLE t (c spans DEFAULT '("[1,5)","[a,c)","{7}",end)')`);
        const snapshot = await snapshotOf(connection);

        const constant = constantOf(snapshot, 't', 'c', connection.major);

        expect(valueOf(constant)).toEqual({
          fields: {
            r: span(integer(1), integer(5)),
            t: span(characters('a'), characters('c')),
            a: integers(7),
            s: characters('end')
          }
        });
      });

      test('of an array of composites and a multirange of texts is read as the values their elements and bounds hold', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE textspan AS RANGE (subtype = text);
        CREATE TYPE pairs AS (a int[], b text);
        CREATE TABLE t (p pairs[] DEFAULT '{"(\\"{1}\\",x)","(\\"{2,3}\\",yy)"}',
          m textspan_multirange DEFAULT '{[a,c),[e,g)}')`);
        const snapshot = await snapshotOf(connection);

        const [composites, multirange] = ['p', 'm'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([composites, multirange]).toMatchObject([
          {
            dimensions: [2],
            elements: [
              { fields: { a: integers(1), b: characters('x') } },
              { fields: { a: integers(2, 3), b: characters('yy') } }
            ]
          },
          {
            ranges: [span(characters('a'), characters('c')), span(characters('e'), characters('g'))]
          }
        ]);
      });

      test('of a type that holds ids is refused, whether it is held alone, in an array, under a domain or in a composite', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE DOMAIN oid_domain AS oid;
        CREATE TYPE with_oid AS (n int, o oid);
        CREATE TABLE t (o oid DEFAULT '5'::oid, x xid DEFAULT '7'::xid,
          v oidvector DEFAULT '1 2'::oidvector, s int2vector DEFAULT '1 2'::int2vector,
          a oid[] DEFAULT '{1,2}'::oid[], d oid_domain DEFAULT '9'::oid_domain,
          c with_oid DEFAULT '(1,5)'::with_oid)`);
        const snapshot = await snapshotOf(connection);

        const read = ['o', 'x', 'v', 's', 'a', 'd', 'c'].map((column) =>
          constantOf(snapshot, 't', column, connection.major)
        );

        // Each says the type that holds the ids, what they are, whether a name replaces them, and
        // the type of the whole value: the one under an array, a domain or a composite is `type`,
        // the column's own is `valueType`
        expect(read).toStrictEqual([
          refusal('oid', 'object ids', true, builtIn('oid')),
          refusal('xid', 'transaction ids', false, builtIn('xid')),
          refusal('oidvector', 'object ids', true, builtIn('oidvector')),
          refusal('int2vector', 'column numbers', false, builtIn('int2vector')),
          refusal('oid', 'object ids', true, { kind: 'array', of: builtIn('oid') }),
          // A constant of a domain is stored as the base type's, under a coercion to the domain
          refusal('oid', 'object ids', true, builtIn('oid')),
          refusal('oid', 'object ids', true, expect.objectContaining({ name: 'with_oid' }))
        ]);
      });

      test('of every other type that holds ids SQL can store is refused, empty arrays, ranges and multiranges of them too', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TYPE oid_range AS RANGE (subtype = oid);
        CREATE TABLE t (c cid DEFAULT '3'::cid, x8 xid8 DEFAULT '7'::xid8,
          ps pg_snapshot DEFAULT '10:20:'::pg_snapshot,
          ts txid_snapshot DEFAULT '10:20:'::txid_snapshot,
          e oid[] DEFAULT '{}'::oid[], x xid[] DEFAULT '{}'::xid[],
          r oid_range DEFAULT '[1,5)'::oid_range,
          m oid_multirange DEFAULT '{[1,5)}'::oid_multirange,
          er oid_range DEFAULT 'empty'::oid_range, a aclitem[] DEFAULT '{postgres=r/postgres}')`);
        const snapshot = await snapshotOf(connection);

        const read = ['c', 'x8', 'ps', 'ts', 'e', 'x', 'r', 'm', 'er', 'a'].map((column) =>
          constantOf(snapshot, 't', column, connection.major)
        );

        // The type that holds the ids is the one under the range, the array and the multirange; a
        // multirange's own name is the range's, which the identity says
        expect(read).toStrictEqual([
          refusal('cid', 'command ids', false, builtIn('cid')),
          refusal('xid8', 'transaction ids', false, builtIn('xid8')),
          refusal('pg_snapshot', 'transaction ids', false, builtIn('pg_snapshot')),
          refusal('txid_snapshot', 'transaction ids', false, builtIn('txid_snapshot')),
          refusal('oid', 'object ids', true, { kind: 'array', of: builtIn('oid') }),
          refusal('xid', 'transaction ids', false, { kind: 'array', of: builtIn('xid') }),
          refusal('oid', 'object ids', true, expect.objectContaining({ name: 'oid_range' })),
          refusal('oid', 'object ids', true, expect.objectContaining({ kind: 'multirange' })),
          refusal('oid', 'object ids', true, expect.objectContaining({ name: 'oid_range' })),
          aclitemRefusal({ kind: 'array', of: builtIn('aclitem') })
        ]);
      });

      test('of an array of registered objects is read through its element type, the ids in it named by a second read', async () => {
        const { connection, sql } = await freshDatabase();
        // A constant array and a composite that holds an array of `regtype`, which only the types'
        // facts say hold ids; an array built by `ARRAY[…]` holds its elements as constants
        await sql.query(`CREATE TYPE holder AS (kinds regtype[], n int);
        CREATE TABLE t (r regclass[] DEFAULT '{pg_class}'::regclass[],
          h holder DEFAULT '("{int4,text}",1)',
          a regclass[] DEFAULT ARRAY['pg_class'::regclass])`);
        const snapshot = await snapshotOf(connection);
        const regclass = builtIn('regclass');
        const regtype = builtIn('regtype');

        const [constant, composite, built] = ['r', 'h', 'a'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([constant, composite, built]).toEqual([
          {
            element: regclass,
            dimensions: [1],
            lowerBounds: [1],
            elements: [{ object: PG_CLASS_IDENTITY }]
          },
          {
            fields: {
              kinds: {
                element: regtype,
                dimensions: [2],
                lowerBounds: [1],
                elements: [{ object: builtIn('int4') }, { object: builtIn('text') }]
              },
              n: integer(1)
            }
          },
          { object: PG_CLASS_IDENTITY }
        ]);
      });

      test('of text is read as its characters, whichever header the server wrote', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (short text DEFAULT 'hi',
          long text DEFAULT '${'x'.repeat(200)}')`);
        const snapshot = await snapshotOf(connection);

        const [short, long] = ['short', 'long'].map((column) =>
          valueOf(constantOf(snapshot, 't', column, connection.major))
        );

        expect([short, long]).toEqual([
          { bytes: [104, 105] },
          { bytes: Array.from({ length: 200 }, () => 120) }
        ]);
      });
    });

    describe('an id the database does not have', () => {
      // A default of the type 999999, which no database has, holding the integer 5
      const UNFOUND =
        '{CONST :consttype 999999 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true ' +
        ':constisnull false :location -1 :constvalue 4 [ 5 0 0 0 0 0 0 0 ]}';

      test('is a problem in the identities, never a guess', async () => {
        const { connection, sql } = await freshDatabase();
        const table = tableDefaulting(readTree(UNFOUND, connection.major));

        const identities = await readIdentities(
          sql,
          [table],
          nodeFieldsOf(connection.major),
          'little'
        );

        expect(identities.names.type.get(999_999)).toEqual({
          problem: 'no type has the id 999999'
        });
      });

      test('makes a constant of that type a problem, and not a value', async () => {
        const { connection, sql } = await freshDatabase();
        const tree = readTree(UNFOUND, connection.major);
        const table = tableDefaulting(tree);
        const identities = await readIdentities(
          sql,
          [table],
          nodeFieldsOf(connection.major),
          'little'
        );
        const source = sourceOf('little', identities);

        const [read] = metIn(tree, connection.major).constants.map((part) =>
          decodeDatum(part, source)
        );

        expect(read).toEqual({
          problem: 'the type 999999 has no identity: no type has the id 999999'
        });
      });
    });

    describe('a tree whose node the table does not know', () => {
      test('is kept as the text of the server, with its positions cut out, so a change in it is still seen', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, CONSTRAINT ck CHECK (true))');
        const unknown = (await storedCheck(sql)).replace('{CONST', '{FROBNICATE');

        const read = readExpression(unknown, treeReaderOf(connection.major));

        // The check is one constant, which has one position (15 and 16 write the offset of `true` in
        // the statement, 17 and 18 write -1): the text without it, its two blanks left as they were
        expect(read).toEqual({
          tree: { problem: expect.stringContaining('FROBNICATE') },
          review:
            '{FROBNICATE :consttype 16 :consttypmod -1 :constcollid 0 :constlen 1 :constbyval true ' +
            ':constisnull false  :constvalue 1 [ 1 0 0 0 0 0 0 0 ]}'
        });
      });

      test('is kept in a form that no tree the table knows can equal', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0))');
        const written = await storedCheck(sql);
        const reader = treeReaderOf(connection.major);

        const known = readExpression(written, reader);
        const unknown = readExpression(written.replace('{OPEXPR', '{FROBNICATE'), reader);

        expect([known?.review.startsWith('{"'), unknown?.review.startsWith('{FROBNICATE')]).toEqual(
          [true, true]
        );
      });
    });
  },
  { versions: 'every' }
);
