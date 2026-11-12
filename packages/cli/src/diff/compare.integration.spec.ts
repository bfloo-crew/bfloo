// `diffSnapshots` on two snapshots read from the run's PostgreSQL 16, before and after a migration
// in the same database: a rename told from a drop by PostgreSQL's own ids

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';

import { plain } from '../lib/utils/words.ts';
import { readSnapshot } from '../snapshot/read.ts';
import type { Snapshot, SnapshotColumn } from '../snapshot/types.ts';
import { settingsOf } from '../test/postgres.fixtures.ts';
import { diffSnapshots } from './compare.ts';
import type { Change } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshot(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(read.problem));
  }
  return read.snapshot;
}

// A column of type `integer` as PostgreSQL reports it, the fields a test doesn't care about at
// their plain values
function column(attnum: number, name: string, type: string, rest: Partial<SnapshotColumn> = {}) {
  return {
    attnum,
    name,
    type,
    notNull: false,
    default: null,
    identity: null,
    generated: null,
    collation: null,
    typeOid: 23,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null,
    ...rest
  } satisfies SnapshotColumn;
}

// The stored form of the generation expression `a * n` over a table's first column, as
// PostgreSQL 16 writes it without its locations
function aTimes(n: number): string {
  return `{OPEXPR :opno 514 :opfuncid 141 :opresulttype 23 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 1 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 1 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ ${n} 0 0 0 0 0 0 0 ]}) }`;
}

// The name and kind of the constraint each change of a diff adds or removes; a change of any
// other kind gives an empty list, so the test shows it
function namesAndKinds(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'constraint-added' || change.type === 'constraint-removed'
      ? [change.constraint.name, change.constraint.kind]
      : []
  );
}

// The type, table and constraint name of each constraint a diff adds or removes; a change of any
// other kind gives its type alone, so the test shows it
function constraintMoves(changes: Change[]) {
  return changes.map((change) =>
    change.type === 'constraint-added' || change.type === 'constraint-removed'
      ? [change.type, change.table.name, change.constraint.name]
      : [change.type]
  );
}

// Whether the constraints a diff adds all have an oid of their own
function addedOidsDiffer(changes: Change[]) {
  const oids = changes.flatMap((change) =>
    change.type === 'constraint-added' ? [change.constraint.oid] : []
  );
  return new Set(oids).size === oids.length;
}

// The fields each constraint change of a diff names; a change of any other kind gives none
function changedFields(changes: Change[]) {
  return changes.map((change) => (change.type === 'constraint-changed' ? change.fields : []));
}

// The changes between the snapshots of a test's database before and after a migration, in one
// database
async function migrate(sql: Client, connection: DatabaseConnection, migration: string) {
  const before = await snapshotOf(connection);
  await sql.query(migration);
  return diffSnapshots(before, await snapshotOf(connection), { sameDatabase: true });
}

describePostgres("the run's server", () => {
  describe('diffSnapshots', () => {
    test('tells what a migration changed, by PostgreSQL’s ids', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TABLE users (id int, mail text, legacy int, qty int, name text);
        CREATE TABLE orders (id int);`);
      const before = await snapshotOf(connection);

      // A rename of a table and a column, a column dropped and added again under its name, a
      // type changed, a NOT NULL added and a table added
      await sql.query(`ALTER TABLE users RENAME TO people;
        ALTER TABLE people RENAME COLUMN mail TO email;
        ALTER TABLE people DROP COLUMN legacy;
        ALTER TABLE people ADD COLUMN legacy int;
        ALTER TABLE people ALTER COLUMN qty TYPE bigint;
        ALTER TABLE people ALTER COLUMN name SET NOT NULL;
        CREATE TABLE audit_log (id int);`);
      const after = await snapshotOf(connection);
      const people = { namespace: 'public', name: 'people' };

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        {
          type: 'table-added',
          table: { namespace: 'public', name: 'audit_log' },
          tableKind: 'table'
        },
        { type: 'table-renamed', before: { namespace: 'public', name: 'users' }, after: people },
        { type: 'column-renamed', table: people, attnum: 2, before: 'mail', after: 'email' },
        { type: 'column-removed', table: people, column: column(3, 'legacy', 'integer') },
        {
          type: 'column-changed',
          table: people,
          column: 'qty',
          fields: { type: { before: 'integer', after: 'bigint' } }
        },
        {
          type: 'column-changed',
          table: people,
          column: 'name',
          fields: { notNull: { before: false, after: true } }
        },
        { type: 'column-added', table: people, column: column(6, 'legacy', 'integer') }
      ]);
    });

    test('tells a table moved to another schema and renamed, as PostgreSQL keeps its oid', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int)');
      const before = await snapshotOf(connection);

      await sql.query(`CREATE SCHEMA audit;
        ALTER TABLE users SET SCHEMA audit;
        ALTER TABLE audit.users RENAME TO people;`);
      const after = await snapshotOf(connection);

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        {
          type: 'table-moved',
          before: { namespace: 'public', name: 'users' },
          after: { namespace: 'audit', name: 'people' }
        }
      ]);
    });

    test('tells two columns swapped by name from their attnums', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int, b text)');
      const before = await snapshotOf(connection);

      await sql.query(`ALTER TABLE t RENAME COLUMN a TO tmp;
        ALTER TABLE t RENAME COLUMN b TO a;
        ALTER TABLE t RENAME COLUMN tmp TO b;`);
      const after = await snapshotOf(connection);
      const table = { namespace: 'public', name: 't' };

      expect(diffSnapshots(before, after, { sameDatabase: true })).toEqual([
        { type: 'column-renamed', table, attnum: 1, before: 'a', after: 'b' },
        { type: 'column-renamed', table, attnum: 2, before: 'b', after: 'a' }
      ]);
    });

    test('gives the column rename alone when a generated expression reads the column', async () => {
      const { connection, sql } = await freshDatabase();
      // g's generated expression reads a; d and e carry stored defaults that must stay unchanged
      // beside the rename
      await sql.query(`CREATE TABLE t (
        a int, g int GENERATED ALWAYS AS (a * 2) STORED, d int DEFAULT 7
      )`);
      await sql.query('ALTER TABLE t ADD COLUMN e int DEFAULT 1');

      const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME COLUMN a TO b');

      expect(changes).toEqual([
        {
          type: 'column-renamed',
          table: { namespace: 'public', name: 't' },
          attnum: 1,
          before: 'a',
          after: 'b'
        }
      ]);
    });

    test('gives no change when a sequence a default uses is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE SEQUENCE s1;
        CREATE TABLE t (id int DEFAULT nextval('s1'))`);

      const changes = await migrate(sql, connection, 'ALTER SEQUENCE s1 RENAME TO s2');

      expect(changes).toEqual([]);
    });

    test('gives no change when an enum type is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE TYPE mood AS ENUM ('a', 'b');
        CREATE TABLE t (m mood, n mood[])`);

      const changes = await migrate(sql, connection, 'ALTER TYPE mood RENAME TO feeling');

      expect(changes).toEqual([]);
    });

    test('gives no change when the very same default is set again', async () => {
      const { connection, sql } = await freshDatabase();
      // g reads a, and its stored expression must not move when a's default is set again
      await sql.query(`CREATE TABLE t (a int DEFAULT 5, g int GENERATED ALWAYS AS (a * 2) STORED)`);

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a SET DEFAULT   5'
      );

      expect(changes).toEqual([]);
    });

    test('tells a new default, with the printed one before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int DEFAULT 5)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a SET DEFAULT 6');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { default: { before: '5', after: '6' } }
        }
      ]);
    });

    // PostgreSQL 16 can't change a generated column's expression in place (SET EXPRESSION is 17's)
    // (as of 2026-11-12), so a column given another one is a removal and an addition, never a
    // change. The same-database branch comparing a generated expression's stored form is covered
    // by the unit test only
    test('tells a generated column given another expression as a removal and an addition', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int, g int GENERATED ALWAYS AS (a * 2) STORED)');

      const changes = await migrate(
        sql,
        connection,
        `ALTER TABLE t DROP COLUMN g;
        ALTER TABLE t ADD COLUMN g int GENERATED ALWAYS AS (a * 3) STORED`
      );

      const table = { namespace: 'public', name: 't' };

      expect(changes).toEqual([
        {
          type: 'column-removed',
          table,
          column: column(2, 'g', 'integer', {
            generated: '(a * 2)',
            generatedStored: aTimes(2)
          })
        },
        {
          type: 'column-added',
          table,
          column: column(3, 'g', 'integer', {
            generated: '(a * 3)',
            generatedStored: aTimes(3)
          })
        }
      ]);
    });

    test('gives no change for a type cast again to the same type with a default', async () => {
      const { connection, sql } = await freshDatabase();
      // ALTER COLUMN TYPE re-parses the default, which PostgreSQL then stores with other
      // collation ids than CREATE TABLE left, printing it alike
      await sql.query(`CREATE TABLE t (h varchar(10) DEFAULT 'x')`);

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN h TYPE varchar(10)'
      );

      expect(changes).toEqual([]);
    });

    test('tells only the type of an int column with a default changed to bigint', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (i int DEFAULT 1)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN i TYPE bigint');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'i',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('tells only the type of a numeric column with a default given a wider precision', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (n numeric(10,2) DEFAULT 1.5)');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN n TYPE numeric(12,2)'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'n',
          fields: { type: { before: 'numeric(10,2)', after: 'numeric(12,2)' } }
        }
      ]);
    });

    test('gives no change when a collation a column uses is renamed', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query(`CREATE COLLATION c1 (provider = libc, locale = 'C');
        CREATE TABLE t (a text COLLATE c1)`);

      const changes = await migrate(sql, connection, 'ALTER COLLATION c1 RENAME TO c2');

      expect(changes).toEqual([]);
    });

    test('tells a length changed, with the printed type before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a varchar(20))');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a TYPE varchar(30)'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { type: { before: 'character varying(20)', after: 'character varying(30)' } }
        }
      ]);
    });

    test('tells a type changed from integer to bigint', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a int)');

      const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a TYPE bigint');

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { type: { before: 'integer', after: 'bigint' } }
        }
      ]);
    });

    test('tells a collation changed, with the printed one before and after', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE t (a text COLLATE "C")');

      const changes = await migrate(
        sql,
        connection,
        'ALTER TABLE t ALTER COLUMN a TYPE text COLLATE "POSIX"'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: { namespace: 'public', name: 't' },
          column: 'a',
          fields: { collation: { before: '"C"', after: '"POSIX"' } }
        }
      ]);
    });

    test('gives no change for a database read twice', async () => {
      const { connection, sql } = await freshDatabase();
      await sql.query('CREATE TABLE users (id int, email text)');
      const first = await snapshotOf(connection);

      const second = await snapshotOf(connection);

      expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
    });

    describe('constraints', () => {
      // A table with a unique key, a foreign key and a check over the columns a rename will touch
      const SETUP = `CREATE TABLE parent (id int PRIMARY KEY);
        CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a, b),
          CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id), CONSTRAINT ck CHECK (a > 0))`;

      test('reports only the column rename when a column of a unique key, a foreign key and a check is renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(SETUP);

        const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME COLUMN a TO aa');

        expect(changes).toEqual([
          {
            type: 'column-renamed',
            table: { namespace: 'public', name: 't' },
            attnum: 1,
            before: 'a',
            after: 'aa'
          }
        ]);
      });

      test('reports only the type change when a column under a check and a unique key is retyped', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          `CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0), CONSTRAINT u UNIQUE (a))`
        );

        const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a TYPE bigint');

        expect(changes).toEqual([
          {
            type: 'column-changed',
            table: { namespace: 'public', name: 't' },
            column: 'a',
            fields: { type: { before: 'integer', after: 'bigint' } }
          }
        ]);
      });

      test('reports one rename when a constraint is renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(SETUP);

        const changes = await migrate(sql, connection, 'ALTER TABLE t RENAME CONSTRAINT u TO u2');

        expect(changes).toEqual([
          {
            type: 'constraint-renamed',
            table: { namespace: 'public', name: 't' },
            oid: expect.any(Number),
            before: 'u',
            after: 'u2'
          }
        ]);
      });

      test('adds a constraint of each kind, in name order', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (id int NOT NULL, a int, r int4range)`);

        const changes = await migrate(
          sql,
          connection,
          `ALTER TABLE t ADD CONSTRAINT c_pk PRIMARY KEY (id);
          ALTER TABLE t ADD CONSTRAINT d_unique UNIQUE (a);
          ALTER TABLE t ADD CONSTRAINT b_fk FOREIGN KEY (a) REFERENCES parent (id);
          ALTER TABLE t ADD CONSTRAINT a_check CHECK (a > 0);
          ALTER TABLE t ADD CONSTRAINT e_ex EXCLUDE USING gist (r WITH &&)`
        );

        expect(namesAndKinds(changes)).toEqual([
          ['a_check', 'check'],
          ['b_fk', 'foreign-key'],
          ['c_pk', 'primary-key'],
          ['d_unique', 'unique'],
          ['e_ex', 'exclusion']
        ]);
      });

      test('removes a constraint of each kind, in name order', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (id int, a int, r int4range, CONSTRAINT c_pk PRIMARY KEY (id),
            CONSTRAINT d_unique UNIQUE (a), CONSTRAINT b_fk FOREIGN KEY (a) REFERENCES parent (id),
            CONSTRAINT a_check CHECK (a > 0), CONSTRAINT e_ex EXCLUDE USING gist (r WITH &&))`);

        const changes = await migrate(
          sql,
          connection,
          `ALTER TABLE t DROP CONSTRAINT a_check, DROP CONSTRAINT b_fk, DROP CONSTRAINT c_pk,
            DROP CONSTRAINT d_unique, DROP CONSTRAINT e_ex`
        );

        expect(namesAndKinds(changes)).toEqual([
          ['a_check', 'check'],
          ['b_fk', 'foreign-key'],
          ['c_pk', 'primary-key'],
          ['d_unique', 'unique'],
          ['e_ex', 'exclusion']
        ]);
      });

      test('reports one change of validated when a NOT VALID check is validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
          ALTER TABLE t ADD CONSTRAINT ck CHECK (a > 0) NOT VALID`);

        const changes = await migrate(sql, connection, 'ALTER TABLE t VALIDATE CONSTRAINT ck');

        expect(changes).toEqual([
          {
            type: 'constraint-changed',
            table: { namespace: 'public', name: 't' },
            constraint: 'ck',
            fields: ['validated'],
            definition: { before: 'CHECK ((a > 0)) NOT VALID', after: 'CHECK ((a > 0))' }
          }
        ]);
      });

      test('reports a removal and an addition when a foreign key’s ON DELETE is changed by dropping and adding it under its name, as its oid changes', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id))`);

        const changes = await migrate(
          sql,
          connection,
          `ALTER TABLE t DROP CONSTRAINT fk;
          ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) ON DELETE CASCADE`
        );

        expect(changes.map((c) => c.type)).toEqual(['constraint-added', 'constraint-removed']);
      });

      test('reports a change of deferred when a constraint is altered in place', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) DEFERRABLE)`);

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ALTER CONSTRAINT fk INITIALLY DEFERRED'
        );

        expect(changedFields(changes)).toEqual([['deferred']]);
      });

      test('reports a change of deferrable when a constraint is altered in place', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE parent (id int PRIMARY KEY);
          CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES parent (id) DEFERRABLE)`);

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ALTER CONSTRAINT fk NOT DEFERRABLE'
        );

        expect(changedFields(changes)).toEqual([['deferrable']]);
      });

      test('reports only the table rename when the table a foreign key points at is renamed', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(SETUP);

        const changes = await migrate(sql, connection, 'ALTER TABLE parent RENAME TO parent2');

        expect(changes).toEqual([
          {
            type: 'table-renamed',
            before: { namespace: 'public', name: 'parent' },
            after: { namespace: 'public', name: 'parent2' }
          }
        ]);
      });

      test('reports only the table move when the table a foreign key points at is moved to another schema', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${SETUP};
          CREATE SCHEMA other2`);

        const changes = await migrate(sql, connection, 'ALTER TABLE parent SET SCHEMA other2');

        expect(changes).toEqual([
          {
            type: 'table-moved',
            before: { namespace: 'public', name: 'parent' },
            after: { namespace: 'other2', name: 'parent' }
          }
        ]);
      });

      test('lists the columns of a table before its constraints', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int)');

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE t ADD CONSTRAINT u UNIQUE (a), ADD COLUMN b int'
        );

        expect(changes.map((c) => c.type)).toEqual(['column-added', 'constraint-added']);
      });

      // PostgreSQL rebuilds the constraints that use a column whose type changes, so they get new
      // oids; each keeps its name and definition, so only the column's change is reported
      test('reports no constraint on a retyped column, whose oids all change', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${SETUP};
          ALTER TABLE t ADD CONSTRAINT b_ck CHECK (b > 0)`);

        const changes = await migrate(sql, connection, 'ALTER TABLE t ALTER COLUMN a TYPE bigint');

        expect(constraintMoves(changes)).toEqual([['column-changed']]);
      });

      // The clones PostgreSQL makes on partitions of a key or a foreign key are no constraint of
      // anyone's; a check is also added to each partition, which is a table of its own
      test('adds the check to a partitioned table and to each partition, but no clone of a key', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE pt (id int, k int) PARTITION BY RANGE (id);
          CREATE TABLE pt1 PARTITION OF pt FOR VALUES FROM (0) TO (10);
          CREATE TABLE pt2 PARTITION OF pt FOR VALUES FROM (10) TO (20)`);

        const changes = await migrate(
          sql,
          connection,
          `ALTER TABLE pt ADD CONSTRAINT ck CHECK (k > 0);
          ALTER TABLE pt ADD CONSTRAINT pk PRIMARY KEY (id, k)`
        );

        // The primary key also makes its columns NOT NULL: a change of each column, beside them
        expect({
          moves: constraintMoves(changes).filter((move) => move.length > 1),
          oidsDiffer: addedOidsDiffer(changes)
        }).toEqual({
          moves: [
            ['constraint-added', 'pt', 'ck'],
            ['constraint-added', 'pt', 'pk'],
            ['constraint-added', 'pt1', 'ck'],
            ['constraint-added', 'pt2', 'ck']
          ],
          oidsDiffer: true
        });
      });

      test('adds one foreign key to a table pointing at a partitioned table', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE tgt (id int, k int, PRIMARY KEY (id, k))
            PARTITION BY RANGE (id);
          CREATE TABLE tgt1 PARTITION OF tgt FOR VALUES FROM (0) TO (10);
          CREATE TABLE tgt2 PARTITION OF tgt FOR VALUES FROM (10) TO (20);
          CREATE TABLE src (id int, k int)`);

        const changes = await migrate(
          sql,
          connection,
          'ALTER TABLE src ADD CONSTRAINT sfk FOREIGN KEY (id, k) REFERENCES tgt (id, k)'
        );

        expect(namesAndKinds(changes)).toEqual([['sfk', 'foreign-key']]);
      });

      test('lists no constraint of a table created or dropped', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE gone (a int PRIMARY KEY, CHECK (a > 0))');

        const changes = await migrate(
          sql,
          connection,
          'DROP TABLE gone; CREATE TABLE fresh (a int PRIMARY KEY, CHECK (a > 0))'
        );

        expect(changes.map((c) => c.type)).toEqual(['table-added', 'table-removed']);
      });
    });
  });
});
