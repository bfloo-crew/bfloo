// `readSnapshot` (here `readSnapshotOfEverySchema`) on the three things PostgreSQL 18 adds to a
// column and a constraint, which the snapshot reads as fields (as of 2026-11-25): a generated
// column's kind (`generatedKind`, stored or virtual) and its expression for a virtual column too,
// the validity of a column's NOT NULL (`notNullValidated`) and whether a constraint is enforced
// (`enforced`). The first suite runs on every major and proves what 15 to 17 read (a stored
// column's kind, a NOT NULL that is validated, a constraint that is enforced), the second on 18 and
// later, which have the kinds themselves. What PostgreSQL does with each kind is
// `postgres-18.integration.spec.ts`'s

import { describe, expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import type { SnapshotTable } from './types.ts';

// The table of a test's database named so, read as the CLI reads it, or the test fails with why
async function tableOf(connection: DatabaseConnection, name: string): Promise<SnapshotTable> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  const found = read.snapshot.tables.find((table) => table.name === name);
  if (found === undefined) {
    throw new Error(`no table '${name}' in the snapshot`);
  }
  return found;
}

// What a table's columns say of their generation and their NOT NULL, by name, in column order
function columnFacts(table: SnapshotTable) {
  return table.columns.map((column) => ({
    name: column.name,
    notNull: column.notNull,
    notNullValidated: column.notNullValidated,
    generated: column.generated,
    generatedKind: column.generatedKind
  }));
}

// What a table's constraints say of how they check rows, by name, in the snapshot's order
function constraintFacts(table: SnapshotTable) {
  return table.constraints.map((constraint) => ({
    name: constraint.name,
    kind: constraint.kind,
    enforced: constraint.enforced,
    validated: constraint.validated
  }));
}

// What every major reads alike: a plain column, a stored generated one, a NOT NULL, a key and each
// enforced state PostgreSQL 15 to 17 have
describePostgres(
  'the snapshot of the kinds every PostgreSQL major has',
  () => {
    describe('a column', () => {
      test('reads a plain column with no generation kind and a NOT NULL that is validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, b int NOT NULL)');

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts).toEqual([
          {
            name: 'a',
            notNull: false,
            notNullValidated: true,
            generated: null,
            generatedKind: null
          },
          { name: 'b', notNull: true, notNullValidated: true, generated: null, generatedKind: null }
        ]);
      });

      test('reads a stored generated column as stored, with its expression', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, b int GENERATED ALWAYS AS (a * 2) STORED)');

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.generated, fact.generatedKind])).toEqual([
          ['a', null, null],
          ['b', '(a * 2)', 'stored']
        ]);
      });

      test('reads a primary key’s column and a column set NOT NULL later as validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int PRIMARY KEY, v int);
        ALTER TABLE t ALTER COLUMN v SET NOT NULL`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.notNull, fact.notNullValidated])).toEqual([
          ['id', true, true],
          ['v', true, true]
        ]);
      });
    });

    describe('a constraint', () => {
      test('reads each kind of constraint as enforced, validated unless added NOT VALID', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (
          n int UNIQUE,
          CONSTRAINT pos CHECK (n > 0),
          CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id)
        );
        ALTER TABLE t ADD CONSTRAINT later CHECK (n < 100) NOT VALID`);

        const facts = constraintFacts(await tableOf(connection, 't'));

        expect(facts).toEqual([
          { name: 'fk', kind: 'foreign-key', enforced: true, validated: true },
          { name: 'later', kind: 'check', enforced: true, validated: false },
          { name: 'pos', kind: 'check', enforced: true, validated: true },
          { name: 't_n_key', kind: 'unique', enforced: true, validated: true }
        ]);
      });

      test('keeps a NOT NULL out of the constraints, whichever way the server holds it', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (id int PRIMARY KEY, a int NOT NULL)');

        const facts = constraintFacts(await tableOf(connection, 't'));

        expect(facts).toEqual([
          { name: 't_pkey', kind: 'primary-key', enforced: true, validated: true }
        ]);
      });
    });
  },
  { versions: 'every' }
);

// What only PostgreSQL 18 and later have: a virtual column, a NOT NULL added NOT VALID, a
// constraint NOT ENFORCED
describePostgres(
  'the snapshot of what PostgreSQL 18 adds',
  () => {
    describe('a virtual generated column', () => {
      test('reads a virtual column as virtual, with its expression, as a stored one is read', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (
          a int,
          explicit int GENERATED ALWAYS AS (a + 1) VIRTUAL,
          implied int GENERATED ALWAYS AS (a * 2),
          kept int GENERATED ALWAYS AS (a * 3) STORED
        )`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.generated, fact.generatedKind])).toEqual([
          ['a', null, null],
          ['explicit', '(a + 1)', 'virtual'],
          ['implied', '(a * 2)', 'virtual'],
          ['kept', '(a * 3)', 'stored']
        ]);
      });

      test('reads the stored form of a virtual column’s expression, and no default for it', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a int, v int GENERATED ALWAYS AS (a + 1) VIRTUAL)');

        const [, virtual] = (await tableOf(connection, 't')).columns;

        expect([virtual?.default, virtual?.defaultStored]).toEqual([null, null]);
        // The stored form is the review form: the tree as JSON (as of 2026-12-10)
        expect(virtual?.generatedStored).toContain('"opno"');
      });

      test('reads a virtual column declared NOT NULL as NOT NULL and validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(
          'CREATE TABLE t (a int NOT NULL, v int GENERATED ALWAYS AS (a + 1) VIRTUAL NOT NULL)'
        );

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.notNull, fact.notNullValidated])).toEqual([
          ['a', true, true],
          ['v', true, true]
        ]);
      });

      test('reads a virtual column’s expression after SET EXPRESSION, still virtual', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int, v int GENERATED ALWAYS AS (a + 1) VIRTUAL);
        ALTER TABLE t ALTER COLUMN v SET EXPRESSION AS (a * 5)`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.generated, fact.generatedKind])).toEqual([
          ['a', null, null],
          ['v', '(a * 5)', 'virtual']
        ]);
      });
    });

    describe('a NOT NULL added NOT VALID', () => {
      test('reads the column as NOT NULL and not validated, and no constraint for it', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (id int, v int);
        INSERT INTO t VALUES (1, NULL);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID`);

        const table = await tableOf(connection, 't');

        expect(
          columnFacts(table).map((fact) => [fact.name, fact.notNull, fact.notNullValidated])
        ).toEqual([
          ['id', false, true],
          ['v', true, false]
        ]);
        expect(table.constraints).toEqual([]);
      });

      test('reads the column as validated once the constraint is validated, still NOT NULL', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (v int);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID;
        ALTER TABLE t VALIDATE CONSTRAINT v_filled`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.notNull, fact.notNullValidated])).toEqual([
          ['v', true, true]
        ]);
      });

      test('reads the column as validated after SET NOT NULL validates it', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (v int);
        ALTER TABLE t ADD CONSTRAINT v_filled NOT NULL v NOT VALID;
        ALTER TABLE t ALTER COLUMN v SET NOT NULL`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.notNull, fact.notNullValidated])).toEqual([
          ['v', true, true]
        ]);
      });

      test('reads only the NOT VALID column as not validated, beside a validated NOT NULL', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (a int NOT NULL, b int);
        ALTER TABLE t ADD CONSTRAINT b_filled NOT NULL b NOT VALID`);

        const facts = columnFacts(await tableOf(connection, 't'));

        expect(facts.map((fact) => [fact.name, fact.notNull, fact.notNullValidated])).toEqual([
          ['a', true, true],
          ['b', true, false]
        ]);
      });
    });

    describe('a constraint NOT ENFORCED', () => {
      test('reads a check added NOT ENFORCED as not enforced and not validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT pos CHECK (n > 0) NOT ENFORCED`);

        const table = await tableOf(connection, 't');

        expect(constraintFacts(table)).toEqual([
          { name: 'pos', kind: 'check', enforced: false, validated: false }
        ]);
        expect(table.constraints[0]?.definition).toBe('CHECK ((n > 0)) NOT ENFORCED');
      });

      test('reads a foreign key added NOT ENFORCED as not enforced and not validated', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id) NOT ENFORCED`);

        const facts = constraintFacts(await tableOf(connection, 't'));

        expect(facts).toEqual([
          { name: 'fk', kind: 'foreign-key', enforced: false, validated: false }
        ]);
      });

      test('reads a foreign key turned NOT ENFORCED, and enforced again, by ALTER CONSTRAINT', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE p (id int PRIMARY KEY);
        CREATE TABLE t (n int, CONSTRAINT fk FOREIGN KEY (n) REFERENCES p (id))`);
        const enforced = constraintFacts(await tableOf(connection, 't'));
        await sql.query('ALTER TABLE t ALTER CONSTRAINT fk NOT ENFORCED');
        const off = constraintFacts(await tableOf(connection, 't'));
        await sql.query('ALTER TABLE t ALTER CONSTRAINT fk ENFORCED');
        const again = constraintFacts(await tableOf(connection, 't'));

        expect([enforced, off, again]).toEqual([
          [{ name: 'fk', kind: 'foreign-key', enforced: true, validated: true }],
          [{ name: 'fk', kind: 'foreign-key', enforced: false, validated: false }],
          [{ name: 'fk', kind: 'foreign-key', enforced: true, validated: true }]
        ]);
      });

      test('tells a NOT ENFORCED check from an enforced NOT VALID one', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`CREATE TABLE t (n int);
        ALTER TABLE t ADD CONSTRAINT off CHECK (n > 0) NOT ENFORCED,
          ADD CONSTRAINT not_valid CHECK (n > 1) NOT VALID,
          ADD CONSTRAINT valid CHECK (n > 2)`);

        const facts = constraintFacts(await tableOf(connection, 't'));

        expect(facts).toEqual([
          { name: 'not_valid', kind: 'check', enforced: true, validated: false },
          { name: 'off', kind: 'check', enforced: false, validated: false },
          { name: 'valid', kind: 'check', enforced: true, validated: true }
        ]);
      });
    });
  },
  { versions: 'every', from: 18 }
);
