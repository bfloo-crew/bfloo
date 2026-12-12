// `readSnapshot` on the names it reads beside the column numbers of a constraint and an index: a
// key's plain columns by name, its expressions as PostgreSQL prints them,
// the `INCLUDE` columns, a foreign key's own and referenced columns (the referenced table in a
// schema the run does not compare) and the columns of `ON DELETE SET NULL (...)`, each in the
// order of its numbers, on every major

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readSnapshot } from './read.ts';
import type { SnapshotTable } from './types.ts';

// The table `t`, or the one named, of the schema `public` as the CLI reads it, which is the only
// schema compared, or the test fails with why not
async function tableT(connection: DatabaseConnection, name = 't'): Promise<SnapshotTable> {
  const read = await readSnapshot(settingsOf(connection), ['public']);
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  const found = read.snapshot.tables.find((table) => table.name === name);
  if (found === undefined) {
    throw new Error(`no table '${name}' in the snapshot`);
  }
  return found;
}

describePostgres(
  'the names of the columns a constraint and an index use',
  () => {
    test('reads a key by its column names and its expressions as printed, in key order', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE t (a int, "Mixed Case" int, c text, d int);
      CREATE INDEX t_key ON t ("Mixed Case", lower(c), a, (a + d))`);

      const [found] = (await tableT(connection)).indexes;

      expect({ columns: found?.columns, keyNames: found?.keyNames }).toEqual({
        columns: [2, 0, 1, 0],
        keyNames: ['Mixed Case', 'lower(c)', 'a', '(a + d)']
      });
    });

    test('reads the INCLUDE columns by name apart from the key, in their order', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE t (a int, b int, c int);
      CREATE INDEX t_include ON t (a) INCLUDE (c, b)`);

      const [found] = (await tableT(connection)).indexes;

      expect({
        keyNames: found?.keyNames,
        includes: found?.includes,
        includeNames: found?.includeNames
      }).toEqual({ keyNames: ['a'], includes: [3, 2], includeNames: ['c', 'b'] });
    });

    test('gives an index with no INCLUDE no names for it', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int); CREATE INDEX t_a ON t (a)');

      const [found] = (await tableT(connection)).indexes;

      expect(found?.includeNames).toEqual([]);
    });

    test('reads a primary key, a unique and a check by the names of the columns they cover', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE t (a int, b int, c int,
        CONSTRAINT t_pk PRIMARY KEY (c, a),
        CONSTRAINT t_u UNIQUE (b),
        CONSTRAINT t_ck CHECK (a < b),
        CONSTRAINT t_none CHECK (true))`);

      const { constraints } = await tableT(connection);

      expect(constraints.map((c) => [c.name, c.columns, c.columnNames])).toEqual([
        ['t_ck', [1, 2], ['a', 'b']],
        ['t_none', [], []],
        ['t_pk', [3, 1], ['c', 'a']],
        ['t_u', [2], ['b']]
      ]);
    });

    test('reads an exclusion constraint’s expression as printed beside its plain columns', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE t (a int, b int, r int4range,
        CONSTRAINT t_ex EXCLUDE USING gist (r WITH &&, (int4range(a, b)) WITH &&))`);

      const [found] = (await tableT(connection)).constraints;

      expect({ columns: found?.columns, columnNames: found?.columnNames }).toEqual({
        columns: [3, 0],
        columnNames: ['r', 'int4range(a, b)']
      });
    });

    test('reads a check’s reference to the whole row as the table’s name and .*, as printed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE t (a int, b int,
        CONSTRAINT t_whole CHECK (t IS NOT NULL),
        CONSTRAINT t_mixed CHECK (b > 0 AND t IS DISTINCT FROM NULL))`);

      const { constraints } = await tableT(connection);

      // The definition prints the reference the same way
      expect(constraints.map((c) => [c.name, c.columns, c.columnNames, c.definition])).toEqual([
        ['t_mixed', [2, 0], ['b', 't.*'], 'CHECK (((b > 0) AND (t.* IS DISTINCT FROM NULL)))'],
        ['t_whole', [0], ['t.*'], 'CHECK ((t.* IS NOT NULL))']
      ]);
    });

    test('quotes a table’s name that needs it in a check’s reference to the whole row', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE "Order Lines" (a int,
        CONSTRAINT whole CHECK ("Order Lines" IS NOT NULL))`);

      const [found] = (await tableT(connection, 'Order Lines')).constraints;

      expect([found?.columnNames, found?.definition]).toEqual([
        ['"Order Lines".*'],
        'CHECK (("Order Lines".* IS NOT NULL))'
      ]);
    });

    test('reads a foreign key’s own and referenced columns, the table in a schema not compared', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE SCHEMA other;
      CREATE TABLE other.parent (x int, y int, PRIMARY KEY (y, x));
      CREATE TABLE t (a int, b int, CONSTRAINT t_fk FOREIGN KEY (b, a) REFERENCES other.parent (y, x))`);

      const [found] = (await tableT(connection)).constraints;

      expect({
        columns: found?.columns,
        columnNames: found?.columnNames,
        referencedColumns: found?.references?.columns,
        referencedNames: found?.references?.columnNames
      }).toEqual({
        columns: [2, 1],
        columnNames: ['b', 'a'],
        referencedColumns: [2, 1],
        referencedNames: ['y', 'x']
      });
    });

    test('reads the columns of ON DELETE SET NULL (...) by name', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE p (tenant int, id int, PRIMARY KEY (tenant, id));
      CREATE TABLE t (tenant int, parent int, CONSTRAINT t_fk FOREIGN KEY (tenant, parent)
        REFERENCES p (tenant, id) ON DELETE SET NULL (parent))`);

      const [found] = (await tableT(connection)).constraints;

      expect({
        onDeleteColumns: found?.references?.onDeleteColumns,
        onDeleteColumnNames: found?.references?.onDeleteColumnNames
      }).toEqual({ onDeleteColumns: [2], onDeleteColumnNames: ['parent'] });
    });

    test('gives a foreign key with no column list on its ON DELETE action no names for it', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
      CREATE TABLE t (a int, CONSTRAINT t_fk FOREIGN KEY (a) REFERENCES p ON DELETE SET NULL)`);

      const [found] = (await tableT(connection)).constraints;

      expect(found?.references?.onDeleteColumnNames).toEqual([]);
    });

    describe('after a column is renamed', () => {
      test('follows the new name in an index and a constraint, with their numbers unchanged', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, CONSTRAINT t_u UNIQUE (a));
        CREATE INDEX t_b ON t (b)`);
        await sql.query(
          'ALTER TABLE t RENAME COLUMN a TO renamed; ALTER TABLE t RENAME COLUMN b TO also'
        );

        const table = await tableT(connection);

        expect({
          constraint: [table.constraints[0]?.columns, table.constraints[0]?.columnNames],
          index: [table.indexes[0]?.columns, table.indexes[0]?.keyNames]
        }).toEqual({ constraint: [[1], ['renamed']], index: [[2], ['also']] });
      });
    });
  },
  { versions: 'every' }
);
