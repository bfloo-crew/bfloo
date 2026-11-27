// What PostgreSQL 18 does with its three new kinds, measured on the real server through plain SQL
// and nothing of the CLI: a constraint added or turned NOT ENFORCED, a NOT NULL constraint added
// NOT VALID, and a VIRTUAL generated column. Each test states one fact, so the file is the evidence
// the snapshot's reading of these kinds stands on, and a PostgreSQL that changes an answer fails a
// test instead of making a finding lie (measured on the pinned PostgreSQL 18 image, 2026-11-25). It
// runs on 18 and later only: on 15 to 17 these kinds do not exist. The lock tests are a lower
// bound: they read the session's own `pg_locks` with `toContain`, so a lock PostgreSQL adds later
// would not fail them

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase, type TestDatabase } from '@bfloo/test-harness';

// The state of a constraint as pg_constraint holds it, and as PostgreSQL prints its definition
interface ConstraintState {
  // The kind: `c` check, `f` foreign key, `n` not null, `p` primary key
  contype: string;
  // Whether PostgreSQL checks rows against it (`conenforced`, a column that exists from 18)
  enforced: boolean;
  // Whether every row is known to satisfy it (`convalidated`)
  validated: boolean;
  // What `pg_get_constraintdef` prints
  definition: string;
}

// A table's constraint as the catalog holds it, or the test fails when there is none
async function constraintOf(
  sql: TestDatabase['sql'],
  table: string,
  name: string
): Promise<ConstraintState> {
  const { rows } = await sql.query<ConstraintState>(
    `SELECT contype, conenforced AS enforced, convalidated AS validated,
       pg_get_constraintdef(oid) AS definition
     FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`,
    [table, name]
  );
  const found = rows[0];
  if (found === undefined) {
    throw new Error(`${table} has no constraint ${name}`);
  }
  return found;
}

// A table's enforced and validated flags, for a test that only asks what a statement left them as
async function flagsOf(sql: TestDatabase['sql'], table: string, name: string) {
  const { enforced, validated } = await constraintOf(sql, table, name);
  return { enforced, validated };
}

// The identity of a table's file on disk: it changes when the table is rewritten
async function filenodeOf(sql: TestDatabase['sql'], table: string): Promise<string> {
  const { rows } = await sql.query<{ node: string }>(
    'SELECT pg_relation_filenode($1::regclass)::text AS node',
    [table]
  );
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`no table ${table}`);
  }
  return row.node;
}

// Whether a column holds the NOT NULL flag
async function notNullOf(sql: TestDatabase['sql'], table: string, column: string) {
  const { rows } = await sql.query<{ flag: boolean }>(
    'SELECT attnotnull AS flag FROM pg_attribute WHERE attrelid = $1::regclass AND attname = $2',
    [table, column]
  );
  return rows[0]?.flag;
}

// The `attgenerated` of each column of a table that is generated: `s` stored, `v` virtual
async function generatedOf(sql: TestDatabase['sql'], table: string) {
  const { rows } = await sql.query<{ attname: string; attgenerated: string }>(
    "SELECT attname, attgenerated FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND attgenerated <> '' ORDER BY attnum",
    [table]
  );
  return rows;
}

// The modes of the locks the session holds on each table it names, after `statement` ran in a
// transaction that is rolled back. The session asks its own `pg_locks`: no second session is left
// open, and what it holds is what the statement took (plus the shares its own checks take)
async function locksOf(sql: TestDatabase['sql'], statement: string, tables: string[]) {
  await sql.query('BEGIN');
  try {
    await sql.query(statement);
    const { rows } = await sql.query<{ relname: string; mode: string }>(
      `SELECT c.relname, l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
       WHERE l.pid = pg_backend_pid() AND c.relname = ANY($1) AND c.relnamespace = 'public'::regnamespace`,
      [tables]
    );
    return Object.fromEntries(
      tables.map((table) => [
        table,
        rows
          .filter((row) => row.relname === table)
          .map((row) => row.mode)
          .toSorted()
      ])
    );
  } finally {
    await sql.query('ROLLBACK');
  }
}

// The printed expression a generated column is computed from, as `pg_get_expr` writes it
async function expressionOf(sql: TestDatabase['sql'], table: string, column: string) {
  const { rows } = await sql.query<{ expression: string }>(
    `SELECT pg_get_expr(d.adbin, d.adrelid) AS expression
     FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid = $1::regclass AND a.attname = $2`,
    [table, column]
  );
  return rows[0]?.expression;
}

describePostgres(
  'what PostgreSQL 18 does with its three new kinds',
  () => {
    describe('a constraint added NOT ENFORCED', () => {
      // The CLI must say that no row is checked, and must not call it a constraint that is NOT VALID
      test('a CHECK is stored enforced false and validated false, and prints NOT ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT ENFORCED`);

        expect(await constraintOf(sql, 't', 'pos')).toEqual({
          contype: 'c',
          enforced: false,
          validated: false,
          definition: 'CHECK ((n > 0)) NOT ENFORCED'
        });
      });

      // The proof that "not enforced" means no row is ever checked, new or old
      test('a CHECK takes a row that breaks it', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT ENFORCED`);

        await sql.query('INSERT INTO t VALUES (-5)');

        expect((await sql.query('SELECT n FROM t')).rows).toEqual([{ n: -5 }]);
      });

      // Written with NOT VALID too, the row reads as plain NOT ENFORCED: no third spelling to read
      test('a CHECK added NOT ENFORCED NOT VALID is stored as NOT ENFORCED alone', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT ENFORCED NOT VALID`);

        expect(await constraintOf(sql, 't', 'pos')).toMatchObject({
          enforced: false,
          validated: false,
          definition: 'CHECK ((n > 0)) NOT ENFORCED'
        });
      });

      // The state a constraint added NOT VALID (enforced, not validated) is told apart from
      test('a CHECK added NOT VALID stays enforced and prints NOT VALID', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT VALID`);

        expect(await constraintOf(sql, 't', 'pos')).toMatchObject({
          enforced: true,
          validated: false,
          definition: 'CHECK ((n > 0)) NOT VALID'
        });
      });

      test('a FOREIGN KEY is stored enforced false and validated false, and prints NOT ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED`);

        expect(await constraintOf(sql, 't', 'fk')).toEqual({
          contype: 'f',
          enforced: false,
          validated: false,
          definition: 'FOREIGN KEY (n) REFERENCES p(id) NOT ENFORCED'
        });
      });

      test('a FOREIGN KEY takes a row whose key is in no table', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED`);

        await sql.query('INSERT INTO t VALUES (99)');

        expect((await sql.query('SELECT n FROM t')).rows).toEqual([{ n: 99 }]);
      });

      // A constraint that is NOT ENFORCED has nothing to validate: the CLI never reads it as one a
      // migration will validate later
      test('a CHECK that is NOT ENFORCED can not be validated: 55000', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT ENFORCED`);

        await expect(sql.query('ALTER TABLE t VALIDATE CONSTRAINT pos')).rejects.toMatchObject({
          code: '55000',
          message: 'cannot validate NOT ENFORCED constraint'
        });
      });
    });

    describe('ALTER CONSTRAINT ... ENFORCED and NOT ENFORCED', () => {
      // The CLI only has to read a CHECK's enforcement from what it is added as, never from a change
      test.each([
        { state: 'enforced', definition: 'CHECK (n > 0)', to: 'NOT ENFORCED' },
        { state: 'enforced', definition: 'CHECK (n > 0)', to: 'ENFORCED' },
        { state: 'NOT VALID', definition: 'CHECK (n > 0) NOT VALID', to: 'NOT ENFORCED' },
        { state: 'NOT ENFORCED', definition: 'CHECK (n > 0) NOT ENFORCED', to: 'ENFORCED' },
        { state: 'NOT ENFORCED', definition: 'CHECK (n > 0) NOT ENFORCED', to: 'NOT ENFORCED' }
      ])(
        'refuses to turn a CHECK that is $state to $to: 42809, and leaves it as it was',
        async ({ definition, to }) => {
          const { sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (n int);
          ALTER TABLE t ADD CONSTRAINT pos ${definition}`);
          const before = await constraintOf(sql, 't', 'pos');

          await expect(sql.query(`ALTER TABLE t ALTER CONSTRAINT pos ${to}`)).rejects.toMatchObject(
            { code: '42809' }
          );

          expect(await constraintOf(sql, 't', 'pos')).toEqual(before);
        }
      );

      // A foreign key is the one constraint a migration can turn off and on
      test('turns an enforced and validated FOREIGN KEY to NOT ENFORCED, no longer validated', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int, CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id));
        ALTER TABLE t ALTER CONSTRAINT fk NOT ENFORCED`);

        expect(await constraintOf(sql, 't', 'fk')).toMatchObject({
          enforced: false,
          validated: false,
          definition: 'FOREIGN KEY (n) REFERENCES p(id) NOT ENFORCED'
        });
      });

      // The state a migration that enforces a key again ends in, when every row is good
      test('turns a NOT ENFORCED FOREIGN KEY to ENFORCED, and it ends enforced and validated', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        INSERT INTO p VALUES (1);
        INSERT INTO t VALUES (1);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED;
        ALTER TABLE t ALTER CONSTRAINT fk ENFORCED`);

        expect(await constraintOf(sql, 't', 'fk')).toMatchObject({
          enforced: true,
          validated: true,
          definition: 'FOREIGN KEY (n) REFERENCES p(id)'
        });
      });

      // Why enforcing again is a warning: every existing row is checked, and one that breaks the
      // key fails the migration
      test('fails ENFORCED on a FOREIGN KEY whose table holds a row that breaks it: 23503, and leaves it NOT ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED;
        INSERT INTO t VALUES (99)`);

        await expect(sql.query('ALTER TABLE t ALTER CONSTRAINT fk ENFORCED')).rejects.toMatchObject(
          {
            code: '23503'
          }
        );

        expect(await flagsOf(sql, 't', 'fk')).toEqual({ enforced: false, validated: false });
      });

      // A key added NOT VALID is enforced already: saying so changes nothing and checks no row,
      // so the CLI must not call it "enforced again"
      test('leaves a FOREIGN KEY that is NOT VALID as it is when told ENFORCED, its bad row unchecked', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        INSERT INTO t VALUES (99);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT VALID;
        ALTER TABLE t ALTER CONSTRAINT fk ENFORCED`);

        expect(await flagsOf(sql, 't', 'fk')).toEqual({ enforced: true, validated: false });
      });

      // The three states of a key and where each transition leads: NOT VALID, then NOT ENFORCED,
      // then ENFORCED, which validates
      test('validates a FOREIGN KEY that was NOT VALID once it goes NOT ENFORCED and back to ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT VALID;
        ALTER TABLE t ALTER CONSTRAINT fk NOT ENFORCED`);

        expect(await flagsOf(sql, 't', 'fk')).toEqual({ enforced: false, validated: false });

        await sql.query('ALTER TABLE t ALTER CONSTRAINT fk ENFORCED');

        expect(await flagsOf(sql, 't', 'fk')).toEqual({ enforced: true, validated: true });
      });

      // What a migration that enforces a key again costs: the lock the CLI may say it takes (the
      // shares its own pg_locks query takes on the tables are left out)
      test('takes SHARE ROW EXCLUSIVE on both tables, and ACCESS EXCLUSIVE on the one that holds the key, for ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED`);

        const locks = await locksOf(sql, 'ALTER TABLE t ALTER CONSTRAINT fk ENFORCED', ['t', 'p']);

        expect(locks.t).toContain('AccessExclusiveLock');
        expect(locks.t).toContain('ShareRowExclusiveLock');
        expect(locks.p).toContain('ShareRowExclusiveLock');
        expect(locks.p).not.toContain('AccessExclusiveLock');
      });

      test('takes ACCESS EXCLUSIVE on both tables for NOT ENFORCED', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int, CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id))`);

        const locks = await locksOf(sql, 'ALTER TABLE t ALTER CONSTRAINT fk NOT ENFORCED', [
          't',
          'p'
        ]);

        expect(locks.t).toContain('AccessExclusiveLock');
        expect(locks.p).toContain('AccessExclusiveLock');
      });
    });

    describe('a NOT NULL constraint added NOT VALID', () => {
      // The form PostgreSQL 18 takes: ADD CONSTRAINT <name> NOT NULL <column> NOT VALID. The column's
      // flag is set at once, so the CLI can not read "NOT NULL" from attnotnull alone
      test('sets the column’s NOT NULL flag, and stores a constraint of kind n that is not validated', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL), (2, 5);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        expect(await notNullOf(sql, 't', 'v')).toBe(true);
        expect(await constraintOf(sql, 't', 'v_filled')).toEqual({
          contype: 'n',
          enforced: true,
          validated: false,
          definition: 'NOT NULL v NOT VALID'
        });
      });

      test('adds it to a table that holds NULL, and to a column added in the same statement', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int);
        INSERT INTO t VALUES (1);
        ALTER TABLE t ADD COLUMN z int, ADD CONSTRAINT z_filled NOT NULL z NOT VALID`);

        expect(await flagsOf(sql, 't', 'z_filled')).toEqual({ enforced: true, validated: false });
      });

      // What "inserts and updates are checked" rests on
      test('refuses an insert of NULL: 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        await expect(sql.query('INSERT INTO t VALUES (2, NULL)')).rejects.toMatchObject({
          code: '23502'
        });
      });

      // The rows already there are not checked, but a row that holds NULL can not be updated
      // without fixing it
      test('refuses an update of a row that still holds NULL, even of another column: 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        await expect(sql.query('UPDATE t SET id = 10')).rejects.toMatchObject({ code: '23502' });
      });

      test('fails VALIDATE CONSTRAINT while a row holds NULL: 23502, and leaves it not validated', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        await expect(sql.query('ALTER TABLE t VALIDATE CONSTRAINT v_filled')).rejects.toMatchObject(
          { code: '23502' }
        );

        expect((await flagsOf(sql, 't', 'v_filled')).validated).toBe(false);
      });

      test('validates with VALIDATE CONSTRAINT once no row holds NULL, the flag staying set', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID;
        UPDATE t SET v = 1;
        ALTER TABLE t VALIDATE CONSTRAINT v_filled`);

        expect(await notNullOf(sql, 't', 'v')).toBe(true);
        expect(await flagsOf(sql, 't', 'v_filled')).toEqual({ enforced: true, validated: true });
      });

      // The case a plain SET NOT NULL, read as a danger, must not be taken for on such a column
      test('is validated by SET NOT NULL on the column, under the same constraint, once no row holds NULL', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, 1);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID;
        ALTER TABLE t ALTER COLUMN v SET NOT NULL`);

        expect(await constraintOf(sql, 't', 'v_filled')).toMatchObject({
          contype: 'n',
          validated: true,
          definition: 'NOT NULL v'
        });
      });

      test('fails SET NOT NULL on the column while a row holds NULL: 23502, and leaves the constraint not validated', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        await expect(sql.query('ALTER TABLE t ALTER COLUMN v SET NOT NULL')).rejects.toMatchObject({
          code: '23502'
        });

        expect((await flagsOf(sql, 't', 'v_filled')).validated).toBe(false);
      });

      // No table rewrite: the CLI can call it a check of rows, never a rewrite
      test('does not rewrite the table to add it', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, 1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      test('does not rewrite the table to validate it', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, 1);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t VALIDATE CONSTRAINT v_filled');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });
    });

    describe('what NOT NULL is as a constraint row', () => {
      // The snapshot keeps NOT NULL a property of the column: a row of kind n exists for each
      // NOT NULL column, with a name PostgreSQL gives, whether it was written or implied
      test('a plain SET NOT NULL makes a validated constraint of kind n, named for the table and the column', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        ALTER TABLE t ALTER COLUMN v SET NOT NULL`);

        expect(await constraintOf(sql, 't', 't_v_not_null')).toEqual({
          contype: 'n',
          enforced: true,
          validated: true,
          definition: 'NOT NULL v'
        });
      });

      test('a PRIMARY KEY’s column gets a validated NOT NULL row of its own, beside the key’s', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (id int PRIMARY KEY, w int NOT NULL)');

        const { rows } = await sql.query<{ conname: string; contype: string }>(
          "SELECT conname, contype FROM pg_constraint WHERE conrelid = 't'::regclass ORDER BY conname"
        );

        expect(rows).toEqual([
          { conname: 't_id_not_null', contype: 'n' },
          { conname: 't_pkey', contype: 'p' },
          { conname: 't_w_not_null', contype: 'n' }
        ]);
      });
    });

    describe('a VIRTUAL generated column', () => {
      // The snapshot must read `v` as a generated column that stores nothing
      test('is stored with attgenerated v, and VIRTUAL is the default when neither STORED nor VIRTUAL is written', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (
          a int,
          explicit int GENERATED ALWAYS AS (a + 1) VIRTUAL,
          implied int GENERATED ALWAYS AS (a * 2),
          kept int GENERATED ALWAYS AS (a * 3) STORED
        )`);

        expect(await generatedOf(sql, 't')).toEqual([
          { attname: 'explicit', attgenerated: 'v' },
          { attname: 'implied', attgenerated: 'v' },
          { attname: 'kept', attgenerated: 's' }
        ]);
      });

      // Whether "added NOT NULL" on one is a danger the same way as on a plain column
      test('may be declared NOT NULL, and its flag is set', async () => {
        const { sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL)'
        );

        expect(await notNullOf(sql, 't', 'c')).toBe(true);
      });

      test('checks NOT NULL on the value it computes: an insert that makes it NULL fails with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL)'
        );

        await expect(sql.query('INSERT INTO t VALUES (NULL)')).rejects.toMatchObject({
          code: '23502'
        });
      });

      // The words "adding a column rewrites the table" are false for a virtual one
      test('is added to a table that holds rows without rewriting it', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
        INSERT INTO t SELECT generate_series(1, 5)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ADD COLUMN c int GENERATED ALWAYS AS (a + 1) VIRTUAL');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      // A stored one, beside it, is rewritten: the measurement that tells the two apart
      test('is the difference from a STORED one, whose adding does rewrite the table', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
        INSERT INTO t SELECT generate_series(1, 5)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ADD COLUMN c int GENERATED ALWAYS AS (a + 1) STORED');

        expect(await filenodeOf(sql, 't')).not.toBe(before);
      });

      // The read "the migration fails if any row holds NULL" is true of one added NOT NULL: PostgreSQL
      // computes it for each row to check, though it writes none
      test('does not rewrite the table when added NOT NULL', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query(
          'ALTER TABLE t ADD COLUMN c int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL'
        );

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      test('is checked against the rows when added NOT NULL: a row that makes it NULL fails with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
        INSERT INTO t VALUES (1)`);

        await expect(
          sql.query(
            'ALTER TABLE t ADD COLUMN d int GENERATED ALWAYS AS (NULL::int) VIRTUAL NOT NULL'
          )
        ).rejects.toMatchObject({ code: '23502' });
      });

      test('is checked against the rows by SET NOT NULL: a row that makes it NULL fails with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (NULL::int) VIRTUAL);
        INSERT INTO t VALUES (1)`);

        await expect(sql.query('ALTER TABLE t ALTER COLUMN c SET NOT NULL')).rejects.toMatchObject({
          code: '23502'
        });
      });

      // A stored one fails the same way, so a generated column's expression fills no NOT NULL
      test('is no different from a STORED one in this: added NOT NULL, a row that makes it NULL fails with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int);
        INSERT INTO t VALUES (1)`);

        await expect(
          sql.query(
            'ALTER TABLE t ADD COLUMN d int GENERATED ALWAYS AS (NULL::int) STORED NOT NULL'
          )
        ).rejects.toMatchObject({ code: '23502', message: expect.stringContaining('null values') });
      });

      // A changed expression is told by its own code: its readers see new values at once
      test('takes SET EXPRESSION without rewriting the table, and reads the new value at once', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ALTER COLUMN c SET EXPRESSION AS (a + 10)');

        expect(await filenodeOf(sql, 't')).toBe(before);
        expect((await sql.query('SELECT c FROM t')).rows).toEqual([{ c: 11 }]);
      });

      // On a stored column the same statement is a rewrite: why the two are told apart
      test('is the difference from a STORED one, whose SET EXPRESSION does rewrite the table', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) STORED);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ALTER COLUMN c SET EXPRESSION AS (a + 10)');

        expect(await filenodeOf(sql, 't')).not.toBe(before);
      });

      test('refuses SET EXPRESSION in a table with a CHECK constraint: 0A000', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (a > 0)`);

        await expect(
          sql.query('ALTER TABLE t ALTER COLUMN c SET EXPRESSION AS (a + 10)')
        ).rejects.toMatchObject({ code: '0A000' });
      });

      test('checks SET EXPRESSION with NOT NULL against the rows: a row that makes it NULL fails with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a) VIRTUAL NOT NULL);
        INSERT INTO t VALUES (1)`);

        await expect(
          sql.query('ALTER TABLE t ALTER COLUMN c SET EXPRESSION AS (NULL::int)')
        ).rejects.toMatchObject({ code: '23502' });
      });

      // The "a type change rewrites the table" words are false for a virtual column
      test('takes a type change to a wider type without rewriting the table', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE bigint');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      test('takes a type change to text without rewriting the table', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE text');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      test('takes a type change without rewriting the table when it is NOT NULL', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a) VIRTUAL NOT NULL);
        INSERT INTO t VALUES (1)`);
        const before = await filenodeOf(sql, 't');

        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE bigint');

        expect(await filenodeOf(sql, 't')).toBe(before);
      });

      // A narrowing type change checks no row, as the column holds none: a migration succeeds, and
      // the failure is left to the reads that follow it
      test.each([
        { what: 'a nullable column', declared: '' },
        { what: 'a NOT NULL column', declared: ' NOT NULL' }
      ])(
        'takes a narrowing type change on $what whose value does not fit, and fails every later read of it with 22003',
        async ({ declared }) => {
          const { sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, b int, c int GENERATED ALWAYS AS (a) VIRTUAL${declared});
        INSERT INTO t VALUES (100000, 1)`);

          await sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint');

          await expect(sql.query('SELECT c FROM t')).rejects.toMatchObject({ code: '22003' });
          await expect(sql.query('SELECT * FROM t')).rejects.toMatchObject({ code: '22003' });
        }
      );

      test('reads the other columns of the table after a narrowing type change that no value fits', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, c int GENERATED ALWAYS AS (a) VIRTUAL);
        INSERT INTO t VALUES (100000, 1)`);
        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint');

        expect((await sql.query('SELECT a, b FROM t')).rows).toEqual([{ a: 100000, b: 1 }]);
      });

      // A NOT NULL one is computed on a write to be checked, so the write of such a row fails
      test('refuses an insert of a value that does not fit after a narrowing type change when it is NOT NULL: 22003', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, c int GENERATED ALWAYS AS (a) VIRTUAL NOT NULL);
        INSERT INTO t VALUES (1, 1)`);
        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint');

        await expect(sql.query('INSERT INTO t VALUES (100000, 1)')).rejects.toMatchObject({
          code: '22003'
        });
      });

      test('refuses an update of another column of an existing row whose value does not fit after a narrowing type change when it is NOT NULL: 22003', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, c int GENERATED ALWAYS AS (a) VIRTUAL NOT NULL);
        INSERT INTO t VALUES (100000, 1)`);
        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint');

        await expect(sql.query('UPDATE t SET b = 2')).rejects.toMatchObject({ code: '22003' });
      });

      test('takes an insert of a value that does not fit after a narrowing type change when it is nullable', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, b int, c int GENERATED ALWAYS AS (a) VIRTUAL)`);
        await sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint');

        await sql.query('INSERT INTO t VALUES (100000, 1)');

        expect((await sql.query('SELECT a, b FROM t')).rows).toEqual([{ a: 100000, b: 1 }]);
      });

      // The same change on a stored column is checked against each row it holds, and fails there
      test('is the difference from a STORED one, whose narrowing type change fails with 22003 on the value that does not fit', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a) STORED);
        INSERT INTO t VALUES (100000)`);

        await expect(sql.query('ALTER TABLE t ALTER COLUMN c TYPE smallint')).rejects.toMatchObject(
          { code: '22003' }
        );
      });

      // A type with no automatic conversion is refused before any row is looked at
      test.each([
        { what: 'a table with no rows', rows: '' },
        { what: 'a table whose rows would convert', rows: 'INSERT INTO t VALUES (1)' }
      ])(
        'refuses a type change with no automatic cast, text to integer, on $what: 42804',
        async ({ rows }) => {
          const { sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, c text GENERATED ALWAYS AS (a::text) VIRTUAL);
          ${rows}`);

          await expect(sql.query('ALTER TABLE t ALTER COLUMN c TYPE int')).rejects.toMatchObject({
            code: '42804'
          });
        }
      );

      test('refuses USING in the type change of a generated column', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c text GENERATED ALWAYS AS (a::text) VIRTUAL)`);

        await expect(
          sql.query('ALTER TABLE t ALTER COLUMN c TYPE int USING c::int')
        ).rejects.toMatchObject({ code: '42611' });
      });

      // The printed expression is the one the finding of a changed expression compares
      test.each(['bigint', 'text'])(
        'prints the same expression after a type change to %s',
        async (type) => {
          const { sql } = await freshDatabase();
          await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);
          const before = await expressionOf(sql, 't', 'c');

          await sql.query(`ALTER TABLE t ALTER COLUMN c TYPE ${type}`);

          expect(before).toBe('(a + 1)');
          expect(await expressionOf(sql, 't', 'c')).toBe(before);
        }
      );

      // There is nothing stored to keep, so a migration can not turn it into a plain column this way
      test('refuses DROP EXPRESSION: 0A000', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);

        await expect(
          sql.query('ALTER TABLE t ALTER COLUMN c DROP EXPRESSION')
        ).rejects.toMatchObject({
          code: '0A000'
        });
      });

      test('is the difference from a STORED one, which takes DROP EXPRESSION and becomes a plain column', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (
          a int,
          c int GENERATED ALWAYS AS (a + 1) VIRTUAL,
          s int GENERATED ALWAYS AS (a + 1) STORED
        )`);

        await sql.query('ALTER TABLE t ALTER COLUMN s DROP EXPRESSION');

        expect(await generatedOf(sql, 't')).toEqual([{ attname: 'c', attgenerated: 'v' }]);
      });

      test('may be named by a CHECK constraint, which is enforced and validated when added', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE ok (a int, c int GENERATED ALWAYS AS (a) VIRTUAL);
        INSERT INTO ok VALUES (1);
        ALTER TABLE ok ADD CONSTRAINT pos CHECK (c > 0)`);

        expect(await constraintOf(sql, 'ok', 'pos')).toMatchObject({
          enforced: true,
          validated: true
        });
      });

      test('is checked against the rows by a CHECK constraint that names it: a row that fails it fails with 23514', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a) VIRTUAL);
        INSERT INTO t VALUES (0)`);

        await expect(
          sql.query('ALTER TABLE t ADD CONSTRAINT pos CHECK (c > 0)')
        ).rejects.toMatchObject({ code: '23514' });
      });

      // What the snapshot's indexes can never hold for such a column
      test.each([
        { what: 'an index on it', statement: 'CREATE INDEX ON t (c)' },
        { what: 'an index on an expression of it', statement: 'CREATE INDEX ON t ((c + 1))' },
        {
          what: 'a partial index whose predicate names it',
          statement: 'CREATE INDEX ON t (a) WHERE c > 1'
        },
        { what: 'a UNIQUE constraint on it', statement: 'ALTER TABLE t ADD UNIQUE (c)' },
        { what: 'a PRIMARY KEY on it', statement: 'ALTER TABLE t ADD PRIMARY KEY (c)' },
        {
          what: 'a FOREIGN KEY from it',
          statement: 'ALTER TABLE t ADD FOREIGN KEY (c) REFERENCES p (id)'
        }
      ])('refuses $what: 0A000', async ({ statement }) => {
        const { sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (a int, c int GENERATED ALWAYS AS (a + 1) VIRTUAL)`);

        await expect(sql.query(statement)).rejects.toMatchObject({ code: '0A000' });
      });
    });
  },
  { versions: 'every', from: 18 }
);
