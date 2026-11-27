// What `typeChangeFacts` and the findings state of PostgreSQL, held against the run's PostgreSQL,
// each of 15 to 18: for each type change measured, whether `ALTER COLUMN … TYPE` rewrites the table
// (`pg_class.relfilenode` changes) and whether it fails or alters a row that doesn't fit; that SET
// NOT NULL and ADD COLUMN NOT NULL fail on a row; that a table moved to another schema is no
// longer found by its name; that a dropped column's data is gone

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { typeChangeFacts } from './type-changes.ts';

// One type change to measure: the types, a row that fits both, a row that fits only the first (if
// any; for a pair the rules say always fits, the largest value that should still fit, so the edge
// is measured), and the statement's USING clause where the types have no cast
interface Measured {
  before: string;
  after: string;
  fits: string;
  misfit: string | null;
  using: string | null;
}

// What the statement does on the misfit row: the SQLSTATE it fails with, `rounded` when it
// succeeds with another value, or `fits` when there is no such row
type Outcome = string;

// The type changes the rules know, each with the outcome PostgreSQL gives its misfit row: an
// integer or numeric out of range is 22003, a string too long 22001, text that is no number 22P02
const MEASURED: [Measured, Outcome][] = [
  [row('varchar(10)', 'varchar(20)', `'a'`), 'fits'],
  [row('varchar(10)', 'varchar', `'a'`), 'fits'],
  [row('varchar(10)', 'text', `'a'`), 'fits'],
  [row('varchar', 'text', `'a'`), 'fits'],
  [row('text', 'varchar', `'a'`), 'fits'],
  [row('varchar(20)', 'varchar(10)', `'a'`, `repeat('x', 15)`), '22001'],
  [row('text', 'varchar(10)', `'a'`, `repeat('x', 15)`), '22001'],
  [row('smallint', 'integer', '1'), 'fits'],
  [row('smallint', 'bigint', '1'), 'fits'],
  [row('integer', 'bigint', '1'), 'fits'],
  [row('integer', 'smallint', '1', '70000'), '22003'],
  [row('bigint', 'smallint', '1', '70000'), '22003'],
  [row('bigint', 'integer', '1', '3000000000'), '22003'],
  [row('integer', 'text', '1'), 'fits'],
  [row('text', 'integer', `'1'`, `'abc'`, 'c::integer'), '22P02'],
  [row('real', 'double precision', '1'), 'fits'],
  [row('numeric(10,2)', 'numeric(12,2)', '1.5'), 'fits'],
  [row('numeric(10,2)', 'numeric', '1.5'), 'fits'],
  [row('numeric(10,2)', 'numeric(12,4)', '1.5'), 'fits'],
  [row('numeric(10,2)', 'numeric(8,2)', '1.5', '1234567.89'), '22003'],
  [row('numeric(10,2)', 'numeric(10,1)', '1.5', '1.25'), 'rounded'],
  [row('numeric', 'numeric(10,2)', '1.5', '1.255'), 'rounded'],
  [row('numeric(10,2)', 'smallint', '1', '1.25'), 'rounded'],
  [row('numeric(10,2)', 'integer', '1', '1.25'), 'rounded'],
  [row('numeric(10,2)', 'bigint', '1', '1.25'), 'rounded'],
  [row('numeric(10,2)', 'smallint', '1', '1234567.89'), '22003'],
  [row('numeric(10,0)', 'integer', '1', '3000000000'), '22003'],
  [row('numeric(19,0)', 'bigint', '1', '9223372036854775808'), '22003'],
  [row('numeric', 'integer', '1', '1.5'), 'rounded'],
  [row('numeric(4,0)', 'smallint', '1', '9999'), 'fits'],
  [row('numeric(5,0)', 'smallint', '1', '99999'), '22003'],
  [row('numeric(9,0)', 'integer', '1', '999999999'), 'fits'],
  [row('numeric(10,0)', 'integer', '1', '9999999999'), '22003'],
  [row('numeric(18,0)', 'bigint', '1', '999999999999999999'), 'fits'],
  [row('numeric(5,0)', 'bigint', '1', '99999'), 'fits']
];

// A type change to measure
function row(
  before: string,
  after: string,
  fits: string,
  misfit: string | null = null,
  using: string | null = null
): Measured {
  return { before, after, fits, misfit, using };
}

// A type as `format_type` prints it, from the short name a statement writes
function printed(type: string): string {
  return type.replace('varchar', 'character varying');
}

// What PostgreSQL does for a change: whether it replaced the table's file on a row that fits, and
// what it did to the misfit row in a table of its own
async function measure(change: Measured): Promise<{ rewrites: boolean | null; outcome: Outcome }> {
  const { sql } = await freshDatabase();
  const clause = change.using === null ? '' : ` USING ${change.using}`;
  const alter = (table: string) =>
    `ALTER TABLE ${table} ALTER COLUMN c TYPE ${change.after}${clause}`;
  const file = async () =>
    (await sql.query("SELECT relfilenode FROM pg_class WHERE relname = 't'")).rows[0].relfilenode;

  // 1. A row that fits: whether the table's file was replaced
  await sql.query(`CREATE TABLE t (c ${change.before}); INSERT INTO t VALUES (${change.fits})`);
  const first = await file();
  await sql.query(alter('t'));
  const rewrites = (await file()) !== first;
  if (change.misfit === null) {
    return { rewrites, outcome: 'fits' };
  }

  // 2. A row that doesn't fit: the SQLSTATE of the failure, or `rounded` for a changed value
  await sql.query(`CREATE TABLE u (c ${change.before}); INSERT INTO u VALUES (${change.misfit})`);
  const failure = await sql.query(alter('u')).then(
    () => null,
    (error: unknown) => (error instanceof Error && 'code' in error ? String(error.code) : 'other')
  );
  if (failure !== null) {
    return { rewrites, outcome: failure };
  }
  const kept = await sql.query(`SELECT ${change.misfit} = c AS kept FROM u`);
  return { rewrites, outcome: kept.rows[0].kept ? 'fits' : 'rounded' };
}

describePostgres(
  "the run's server",
  () => {
    describe('typeChangeFacts', () => {
      // Each measured change with its own title, so a failing row names its types
      const rows = MEASURED.map(
        ([change, outcome]) => [`${change.before} to ${change.after}`, change, outcome] as const
      );

      test.each(rows)(
        '%s: says what PostgreSQL does, measured',
        async (_title, change, outcome) => {
          const facts = typeChangeFacts(printed(change.before), printed(change.after));

          expect(await measure(change)).toEqual({ rewrites: facts.rewrites, outcome });
          expect(facts.canLoseData).toBe(outcome !== 'fits');
        }
      );

      test('says nothing of a type outside the measured lists', () => {
        expect(typeChangeFacts('timestamp without time zone', 'timestamp with time zone')).toEqual({
          rewrites: null,
          canLoseData: null
        });
      });
    });

    describe('what the other findings state', () => {
      test('SET NOT NULL fails on a row holding NULL, with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (c integer); INSERT INTO t VALUES (NULL)');

        await expect(sql.query('ALTER TABLE t ALTER COLUMN c SET NOT NULL')).rejects.toMatchObject({
          code: '23502'
        });
      });

      test('ADD COLUMN NOT NULL with no default fails on a table with a row, with 23502', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (a integer); INSERT INTO t VALUES (1)');

        await expect(
          sql.query('ALTER TABLE t ADD COLUMN b integer NOT NULL')
        ).rejects.toMatchObject({
          code: '23502'
        });
      });

      test('a table moved to another schema is no longer found by its name', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE mv (a integer); CREATE SCHEMA other');
        await sql.query('ALTER TABLE mv SET SCHEMA other');

        const found = await sql.query(
          "SELECT to_regclass('mv') AS old, to_regclass('other.mv') AS moved"
        );

        expect(found.rows[0].old).toBeNull();
        expect(found.rows[0].moved).not.toBeNull();
      });

      test('a dropped column’s data is gone, also when one of its name is added again', async () => {
        const { sql } = await freshDatabase();
        await sql.query('CREATE TABLE t (c integer); INSERT INTO t VALUES (7)');
        await sql.query('ALTER TABLE t DROP COLUMN c; ALTER TABLE t ADD COLUMN c integer');

        expect((await sql.query('SELECT c FROM t')).rows).toEqual([{ c: null }]);
      });
    });
  },
  { versions: 'every' }
);
