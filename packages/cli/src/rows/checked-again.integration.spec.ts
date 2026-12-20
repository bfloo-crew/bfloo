// `checkedAgainOf` against real PostgreSQL (as of 2026-12-20), through the whole pipeline of a gate
// (two snapshots of a database, the diff, the findings, the question): what the question says
// PostgreSQL tries again over the converted values, held against the SQLSTATE of the real
// `ALTER TABLE ... TYPE` run on a copy of the table that holds rows. Each kind of object (a unique
// key, an exclusion constraint, a check, a foreign key of the table and of another, an index with an
// expression or a condition) is named where the ALTER fails on it, a NOT VALID one is not named and
// the ALTER goes through; the arithmetic of a check, an index expression and an index condition
// over `integer` and `smallint` is told to overflow exactly where the ALTER fails with 22003, for
// the extreme values of both types; a partition's own unique index, a column renamed in the same
// change and an object the same change adds are held too

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import { type DatabaseConnection, describePostgres, freshDatabase } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { diffSnapshots } from '../diff/compare.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { questionsOf } from './questions.ts';
import type { CheckedAgain, ObjectName } from './types.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) {
    throw new Error(plain(failureSentence(read.problem)));
  }
  return read.snapshot;
}

// The SQLSTATE PostgreSQL ends the statements with, run in a transaction that is rolled back
// whatever they do, or null for statements that go through
async function verdictOf(sql: Client, statements: string[]): Promise<string | null> {
  await sql.query('BEGIN');
  try {
    for (const statement of statements) await sql.query(statement);
    return null;
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error && error.code;
    return typeof code === 'string' ? code : 'unknown';
  } finally {
    await sql.query('ROLLBACK');
  }
}

// The name of an object as a line writes it: alone, or with its table when it is another's
function nameOf({ name, table }: ObjectName): string {
  return table === null ? name : `${table}.${name}`;
}

// The SQLSTATE the ALTER of an overflow scenario ends with: 22003 (integer out of range) for an
// expression that overflows on the extreme rows, else none
function verdictWhen(overflows: boolean): string | null {
  return overflows ? '22003' : null;
}

// What the check of the overflow scenarios is told to overflow in when the ALTER ends as given:
// it, exactly when the ALTER fails with 22003 (integer out of range), else nothing
function overflowsWhen(verdict: string | null): string[] {
  return verdict === '22003' ? ['t_expr_check'] : [];
}

// What a scenario is: the statements that make the database (`{type}` is the column's type),
// the type before and after, the rows the copy holds, and the statements the change adds
interface Scenario {
  // The statements that make the table and what it holds, the column's type written `{type}`
  setup: string[];
  // The column's type before the change, and after it
  before: string;
  after: string;
  // The rows the copy holds, each as the values of `(id, v, n)`
  rows?: string[];
  // The statements of the change after the type's, which a rename or a new object adds
  more?: string[];
  // The text after the new type in the statement, as `USING v + 1`
  using?: string;
}

// What a scenario comes to: the SQLSTATE of the real ALTER on a copy that holds the rows, and what
// the question of the head says PostgreSQL tries again
async function runScenario(
  scenario: Scenario
): Promise<{ verdict: string | null; again: string[]; overflows: string[]; asked: CheckedAgain }> {
  // 1. Two databases made alike: a copy that holds the rows and the one the gate reads
  const copy = await freshDatabase();
  const gated = await freshDatabase();
  const made = (type: string) => scenario.setup.map((sql) => sql.replaceAll('{type}', type));
  await copy.sql.query(made(scenario.before).join(';\n'));
  await gated.sql.query(made(scenario.before).join(';\n'));
  for (const row of scenario.rows ?? []) {
    await copy.sql.query(`INSERT INTO t (id, v, n) VALUES ${row}`);
  }

  // 2. The change, as the migration says it
  const column = 'v';
  const using = scenario.using === undefined ? '' : ` ${scenario.using}`;
  const change = [
    `ALTER TABLE t ALTER COLUMN ${column} TYPE ${scenario.after}${using}`,
    ...(scenario.more ?? [])
  ];
  const withoutUsing = [
    `ALTER TABLE t ALTER COLUMN ${column} TYPE ${scenario.after}`,
    ...(scenario.more ?? [])
  ];

  // 3. The verdict on the copy, and the gate's question between the snapshots of the other, which
  // holds no row and has no `USING` to refuse
  const verdict = await verdictOf(copy.sql, change);
  const deployed = await snapshotOf(gated.connection);
  await gated.sql.query(withoutUsing.join(';\n'));
  const head = await snapshotOf(gated.connection);
  const changes = diffSnapshots(deployed, head, { sameDatabase: true });
  const questions = questionsOf({ findings: findingsOf(changes), changes, deployed, head });
  const asked = questions.find((question) => question.counted === 'not_fitting');
  if (asked === undefined || asked.counted !== 'not_fitting') {
    throw new Error('Expected the question of a narrower type');
  }
  return {
    verdict,
    again: asked.checkedAgain.again.map(nameOf),
    overflows: asked.checkedAgain.overflows.map(({ name }) => nameOf(name)),
    asked: asked.checkedAgain
  };
}

// The columns every table of the scenarios has: its key, the converted column and a text
const COLUMNS = 'id integer, v {type}, n text';

// The rows two values round to the same integer: 1.2 and 1.4, each with a text
const ROUNDING_TWICE = ["(1, 1.2, 'a')", "(2, 1.4, 'b')"];

// A row whose value rounds to 100, which a check below 100 refuses once converted
const ROUNDING_UP = ["(1, 99.6, 'a')"];

describePostgres(
  'what PostgreSQL tries again over the converted values, against the real ALTER',
  () => {
    describe('each kind of object, named where the ALTER fails on it', () => {
      test('a unique key', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_v_key UNIQUE (v))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_v_key']);
      });

      test('a primary key', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (id integer, v {type} PRIMARY KEY, n text)`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_pkey']);
      });

      test('a unique index', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS})`, 'CREATE UNIQUE INDEX t_v_idx ON t (v)'],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_v_idx']);
      });

      test('an exclusion constraint', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_v_excl EXCLUDE (v WITH =))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBe('23P01');
        expect(run.again).toEqual(['t_v_excl']);
      });

      test('a check', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_v_check CHECK (v < 100))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_UP
        });

        expect(run.verdict).toBe('23514');
        expect(run.again).toEqual(['t_v_check']);
      });

      test('a foreign key of the table, which the values moved off its parent', async () => {
        const run = await runScenario({
          setup: [
            'CREATE TABLE parents (id bigint PRIMARY KEY)',
            'INSERT INTO parents VALUES (1), (2)',
            `CREATE TABLE t (id integer, v {type} CONSTRAINT t_v_fkey REFERENCES parents (id), n text)`
          ],
          before: 'bigint',
          after: 'integer',
          rows: ["(1, 1, 'a')"],
          using: 'USING v + 10'
        });

        expect(run.verdict).toBe('23503');
        expect(run.again).toEqual(['t_v_fkey']);
      });

      test('a foreign key of another table that points at the column', async () => {
        const run = await runScenario({
          setup: [
            `CREATE TABLE t (id integer, v {type} UNIQUE, n text)`,
            'CREATE TABLE invoices (rate bigint CONSTRAINT invoices_rate_fkey REFERENCES t (v))',
            'INSERT INTO t VALUES (1, 5, $$a$$)',
            'INSERT INTO invoices VALUES (5)'
          ],
          before: 'bigint',
          after: 'integer',
          using: 'USING v + 10'
        });

        expect(run.verdict).toBe('23503');
        expect(run.again).toEqual(['invoices.invoices_rate_fkey', 't_v_key']);
        expect(run.overflows).toEqual([]);
      });

      test('an index whose expression reads the column', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS})`, 'CREATE INDEX t_expr_idx ON t ((v + 1))'],
          before: 'bigint',
          after: 'integer',
          rows: ["(1, 2147483647, 'a')"]
        });

        expect(run.verdict).toBe('22003');
        expect(run.again).toEqual(['t_expr_idx']);
      });

      test('an index whose condition reads the column', async () => {
        const run = await runScenario({
          setup: [
            `CREATE TABLE t (${COLUMNS})`,
            'CREATE INDEX t_cond_idx ON t (id) WHERE v + 1 > 0'
          ],
          before: 'bigint',
          after: 'integer',
          rows: ["(1, 2147483647, 'a')"]
        });

        expect(run.verdict).toBe('22003');
        expect(run.again).toEqual(['t_cond_idx']);
      });
    });

    describe('what is not named, and the ALTER goes through', () => {
      test('a NOT VALID check and a NOT VALID foreign key over the column', async () => {
        // The row holds a value the check refuses and no parent has, so both would fail if the
        // conversion checked them again
        const run = await runScenario({
          setup: [
            'CREATE TABLE parents (id bigint PRIMARY KEY)',
            `CREATE TABLE t (id integer, v {type}, n text)`,
            "INSERT INTO t VALUES (1, 150, 'a')",
            'ALTER TABLE t ADD CONSTRAINT t_v_check CHECK (v < 99) NOT VALID',
            'ALTER TABLE t ADD CONSTRAINT t_v_fkey FOREIGN KEY (v) REFERENCES parents (id) NOT VALID'
          ],
          before: 'bigint',
          after: 'integer'
        });

        expect(run.verdict).toBeNull();
        expect(run.again).toEqual([]);
      });

      test('a NOT VALID foreign key of another table that points at the column', async () => {
        const run = await runScenario({
          setup: [
            `CREATE TABLE t (id integer, v {type} UNIQUE, n text)`,
            'CREATE TABLE invoices (rate bigint)',
            'INSERT INTO invoices VALUES (999)',
            'ALTER TABLE invoices ADD CONSTRAINT invoices_rate_fkey FOREIGN KEY (rate) REFERENCES t (v) NOT VALID'
          ],
          before: 'bigint',
          after: 'integer'
        });

        expect(run.verdict).toBeNull();
        expect(run.again).toEqual(['t_v_key']);
      });

      test('a plain index over the column, which is rebuilt but cannot fail', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS})`, 'CREATE INDEX t_v_idx ON t (v)'],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBeNull();
        expect(run.again).toEqual([]);
      });

      test('a check that reads another column', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_id_check CHECK (id < 100))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBeNull();
        expect(run.again).toEqual([]);
      });
    });

    describe('the arithmetic of a check, which overflows in a narrower integer', () => {
      // The expressions held against the real ALTER, by the type the column becomes: each is a
      // check over the column, true for every row before the change, with whether the extreme rows
      // make the ALTER fail with 22003 (integer out of range), and so whether it is told to
      // overflow, for bigint to integer and for integer to smallint (as of 2026-12-20, on PostgreSQL
      // 16 and 18). They differ where a constant is an integer: `v + 1` is computed in integer for a
      // smallint, which cannot overflow it, and `coalesce(v, 1) + 1` keeps the bigint of the column
      // it was written for, which the conversion does not narrow
      const EXPRESSIONS: [string, boolean, boolean][] = [
        ['v + 1', true, false],
        ['v - 1', true, false],
        ['v * 2', true, false],
        ['- v', true, true],
        ['abs(v)', true, true],
        ['@ v', true, true],
        ['v * v', true, true],
        ['v % 10', false, false],
        ['v << 2', false, false],
        ['v & 3', false, false],
        ['v + 3000000000', false, false],
        ['v::numeric * 2', false, false],
        ['greatest(v, 0)', false, false],
        ['coalesce(v, 1) + 1', false, false],
        ['mod(v, 7)', false, false],
        ['length(n) * 2', false, false],
        ['CASE WHEN v > 5 THEN v * 2 ELSE 0 END', true, false],
        ['v + v', true, true]
      ];

      // The extreme values of integer, and of smallint, with the plain ones
      const EXTREMES = [
        "(1, 2147483647, 'a')",
        "(2, -2147483648, 'b')",
        "(3, 32767, 'c')",
        "(4, -32768, 'd')",
        "(5, 5, 'e')",
        "(6, 0, 'f')"
      ];

      // The extreme values of smallint alone, which fit it
      const SMALL_EXTREMES = ["(3, 32767, 'c')", "(4, -32768, 'd')", "(5, 5, 'e')", "(6, 0, 'f')"];

      test.each(EXPRESSIONS)(
        'bigint to integer: %s is told to overflow exactly where the ALTER fails',
        async (expression, overflows) => {
          const run = await runScenario({
            setup: [
              `CREATE TABLE t (${COLUMNS}, CONSTRAINT t_expr_check CHECK ((${expression}) IS DISTINCT FROM 7777777777))`
            ],
            before: 'bigint',
            after: 'integer',
            rows: EXTREMES
          });

          expect(run.verdict).toBe(verdictWhen(overflows));
          expect(run.overflows).toEqual(overflowsWhen(run.verdict));
        }
      );

      test.each(EXPRESSIONS)(
        'integer to smallint: %s is told to overflow exactly where the ALTER fails',
        async (expression, _, overflows) => {
          const run = await runScenario({
            setup: [
              `CREATE TABLE t (${COLUMNS}, CONSTRAINT t_expr_check CHECK ((${expression}) IS DISTINCT FROM 7777777777))`
            ],
            before: 'integer',
            after: 'smallint',
            rows: SMALL_EXTREMES
          });

          expect(run.verdict).toBe(verdictWhen(overflows));
          expect(run.overflows).toEqual(overflowsWhen(run.verdict));
        }
      );

      test('tells no overflow of a check that reads the column but does its arithmetic on another', async () => {
        const run = await runScenario({
          setup: [
            `CREATE TABLE t (${COLUMNS}, CONSTRAINT t_expr_check CHECK (length(n) * 2 > 0 AND v > -1))`
          ],
          before: 'bigint',
          after: 'integer',
          rows: ["(1, 2147483647, 'a')", "(2, 5, 'b')"]
        });

        expect(run.verdict).toBeNull();
        expect(run.again).toEqual(['t_expr_check']);
        expect(run.overflows).toEqual([]);
      });

      test('tells the overflow of an index expression and of an index condition', async () => {
        const run = await runScenario({
          setup: [
            `CREATE TABLE t (${COLUMNS})`,
            'CREATE INDEX t_expr_idx ON t ((v + 1))',
            'CREATE INDEX t_cond_idx ON t (id) WHERE v * 2 > 0'
          ],
          before: 'bigint',
          after: 'integer',
          rows: EXTREMES
        });

        expect(run.verdict).toBe('22003');
        expect(run.overflows).toEqual(['t_cond_idx', 't_expr_idx']);
      });
    });

    describe('the partitions, a renamed column and what the same change adds', () => {
      test('a partition’s own unique index is named alone', async () => {
        const run = await runScenario({
          setup: [
            'CREATE TABLE t (id integer, v {type}, n text) PARTITION BY RANGE (id)',
            'CREATE TABLE t_a PARTITION OF t FOR VALUES FROM (0) TO (100)',
            'CREATE UNIQUE INDEX t_a_v_idx ON t_a (v)'
          ],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_a_v_idx']);
      });

      test('a check the parent gave its partitions is named once', async () => {
        const run = await runScenario({
          setup: [
            'CREATE TABLE t (id integer, v {type}, n text, CONSTRAINT t_v_check CHECK (v < 100)) PARTITION BY RANGE (id)',
            'CREATE TABLE t_a PARTITION OF t FOR VALUES FROM (0) TO (100)'
          ],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_UP
        });

        expect(run.verdict).toBe('23514');
        expect(run.again).toEqual(['t_v_check']);
      });

      test('a column renamed in the same change is found by the head’s name', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_v_key UNIQUE (v))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE,
          more: ['ALTER TABLE t RENAME COLUMN v TO w']
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_v_key']);
      });

      test('a key the same change adds is left out, as its own finding tells it', async () => {
        const run = await runScenario({
          setup: [`CREATE TABLE t (${COLUMNS}, CONSTRAINT t_old_check CHECK (v < 100))`],
          before: 'numeric(10,2)',
          after: 'integer',
          rows: ROUNDING_TWICE,
          more: ['ALTER TABLE t ADD CONSTRAINT t_new_key UNIQUE (v)']
        });

        expect(run.verdict).toBe('23505');
        expect(run.again).toEqual(['t_old_check']);
      });
    });
  },
  { versions: 'every' }
);
