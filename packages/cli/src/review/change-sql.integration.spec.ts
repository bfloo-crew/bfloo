// The SQL of every kind of change, run on PostgreSQL 15 to 18: each case starts from a base schema,
// makes the head's changes for real, snapshots both and takes the changes from the diff, runs the
// SQL written for them (`sqlScript`) on a fresh copy of the base, and finds the snapshot of the
// copy equal to the head's. The cases are grouped by what they change, many kinds to a group, so
// the suite makes a handful of databases and not one for each kind (as of 2026-11-30)

import { expect, test } from 'bun:test';

import { failureSentence } from '@bfloo/database/connection/explain';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  type TestDatabase
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { changesAcross } from '../diff/across.fixtures.ts';
import { diffSnapshots } from '../diff/compare.ts';
import type { Change } from '../diff/types.ts';
import type { Snapshot } from '../snapshot/types.ts';
import { readSnapshotOfEverySchema } from '../test/snapshot.fixtures.ts';
import { CANNOT_WRITE } from './constants.ts';
import { sqlScript } from './sql-script.ts';

// The snapshot of a test's database, read as the CLI reads it, or the test fails with why not
async function snapshotOf(connection: DatabaseConnection): Promise<Snapshot> {
  const read = await readSnapshotOfEverySchema(settingsOf(connection));
  if ('problem' in read) throw new Error(plain(failureSentence(read.problem)));
  return read.snapshot;
}

// What a case holds: the base schema, the head's changes as SQL, the kinds of change the diff
// must find (each listed once), and whether both snapshots come from one database, as in a replay
// (renames are told), or from two, as a gate reads a target (nothing is renamed, and a column
// made again is one column changed)
interface Case {
  base: string;
  head: string;
  kinds: Change['type'][];
  sameDatabase: boolean;
}

// What running a case finds: the kinds of change the diff found, the comment lines for what could
// not be written, what still differs between the copy the SQL made and the head, and whether the
// copy's partitioned tables are split as the head's
interface Proof {
  kinds: string[];
  unwritten: string[];
  differences: Change[];
  sameSplits: boolean;
}

// The proof a case wants: its kinds, and nothing unwritten, no difference and the same splits
function provedBy(input: Case): Proof {
  return { kinds: [...input.kinds].sort(), unwritten: [], differences: [], sameSplits: true };
}

// Runs one statement of a script on a database, or fails with the statement and why
async function run(database: TestDatabase, line: string): Promise<void> {
  try {
    await database.sql.query(line);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`${line}\n${why}`, { cause: error });
  }
}

// Runs a case: the base and the head made, the diff taken, the SQL written for its changes, run on
// a copy of the base, and the copy compared with the head
async function proves(input: Case): Promise<Proof> {
  // 1. The base and the head, in one database or in two, each snapshotted
  const first = await freshDatabase();
  await first.sql.query(input.base);
  const before = await snapshotOf(first.connection);
  const second = input.sameDatabase ? first : await freshDatabase();
  if (!input.sameDatabase) await second.sql.query(input.base);
  await second.sql.query(input.head);
  const after = await snapshotOf(second.connection);

  // 2. The changes, and the script written for them
  const changes = input.sameDatabase
    ? diffSnapshots(before, after, { sameDatabase: true })
    : changesAcross(before, after);
  const script = sqlScript(changes, { before, after, major: first.connection.major });

  // 3. The script run on a copy of the base, a statement at a time (the comment lines left
  // alone), and the copy snapshotted
  const copy = await freshDatabase();
  await copy.sql.query(input.base);
  for (const line of script.filter((one) => !one.startsWith('--'))) await run(copy, line);
  const made = await snapshotOf(copy.connection);

  // 4. What was found: the kinds, what was not written, and how the copy differs from the head
  const splitsOf = (snapshot: Snapshot) =>
    snapshot.tables.map((table) => [table.namespace, table.name, table.partitionKey]);
  return {
    kinds: [...new Set(changes.map((change) => change.type))].sort(),
    unwritten: script.filter((line) => line.startsWith(CANNOT_WRITE)),
    differences: changesAcross(made, after),
    sameSplits: JSON.stringify(splitsOf(made)) === JSON.stringify(splitsOf(after))
  };
}

describePostgres(
  'the SQL of the changes, written from the two snapshots',
  () => {
    test('makes an enum type added, removed, renamed, moved and changed, its columns with it', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: [
          'enum-added',
          'enum-removed',
          'enum-renamed',
          'enum-moved',
          'enum-label-added',
          'enum-label-removed',
          'enum-label-renamed',
          'enum-labels-reordered'
        ],
        base: `
          CREATE SCHEMA ref;
          CREATE SCHEMA ref2;
          CREATE TYPE ref.side AS ENUM ('buy', 'sell');
          CREATE TYPE ref.status AS ENUM ('new', 'open', 'filled');
          CREATE TYPE ref.old_kind AS ENUM ('a', 'b');
          CREATE TYPE ref.moved AS ENUM ('x', 'y');
          CREATE TYPE ref.shape AS ENUM ('square', 'circle', 'triangle');
          CREATE TYPE ref.rank AS ENUM ('lo', 'mid', 'hi');
          CREATE TYPE ref.mood AS ENUM ('happy', 'sad');
          CREATE TABLE ref.deals (
            id integer, side ref.side, status ref.status, shape ref.shape, shapes ref.shape[],
            rank ref.rank NOT NULL DEFAULT 'mid', mood ref.mood
          )`,
        head: `
          ALTER TYPE ref.side RENAME TO trade_side;
          ALTER TYPE ref.status ADD VALUE 'pending' BEFORE 'new';
          ALTER TYPE ref.status ADD VALUE 'partially' AFTER 'open';
          CREATE TYPE ref.tif AS ENUM ('gtc', 'ioc');
          DROP TYPE ref.old_kind;
          ALTER TYPE ref.moved SET SCHEMA ref2;
          ALTER TYPE ref.mood RENAME VALUE 'sad' TO 'unhappy';
          ALTER TYPE ref.shape RENAME TO shape_old;
          CREATE TYPE ref.shape AS ENUM ('square', 'triangle');
          ALTER TABLE ref.deals
            ALTER COLUMN shape TYPE ref.shape USING shape::text::ref.shape,
            ALTER COLUMN shapes TYPE ref.shape[] USING shapes::text[]::ref.shape[];
          DROP TYPE ref.shape_old;
          ALTER TYPE ref.rank RENAME TO rank_old;
          CREATE TYPE ref.rank AS ENUM ('hi', 'mid', 'lo');
          ALTER TABLE ref.deals
            ALTER COLUMN rank DROP DEFAULT,
            ALTER COLUMN rank TYPE ref.rank USING rank::text::ref.rank,
            ALTER COLUMN rank SET DEFAULT 'mid';
          DROP TYPE ref.rank_old`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a table added, removed, renamed, moved and its partitions attached, detached and bounded again', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: [
          'table-added',
          'table-removed',
          'table-renamed',
          'table-moved',
          'partition-attached',
          'partition-detached',
          'partition-bound-changed',
          'constraint-removed'
        ],
        base: `
          CREATE SCHEMA market;
          CREATE SCHEMA trading;
          CREATE TABLE market.candles (id integer PRIMARY KEY, open_time timestamptz NOT NULL);
          CREATE TABLE market.trash (id integer);
          CREATE TABLE market.stray (id integer);
          CREATE TABLE market.ticks (id integer NOT NULL, ts timestamptz NOT NULL)
            PARTITION BY RANGE (ts);
          CREATE TABLE market.ticks_2026_09 PARTITION OF market.ticks
            FOR VALUES FROM ('2026-09-01') TO ('2026-10-01');
          CREATE TABLE market.ticks_2026_10 PARTITION OF market.ticks
            FOR VALUES FROM ('2026-10-01') TO ('2026-11-01');
          CREATE TABLE market.ticks_2026_11 PARTITION OF market.ticks
            FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');
          CREATE TABLE market.ticks_2027 (id integer NOT NULL, ts timestamptz NOT NULL);
          CREATE TABLE trading.a_orders (id integer PRIMARY KEY);
          CREATE TABLE trading.fills (
            id integer, order_id integer,
            CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id) REFERENCES trading.a_orders (id)
          )`,
        head: `
          ALTER TABLE market.candles RENAME TO ohlc;
          DROP TABLE market.trash;
          ALTER TABLE market.stray SET SCHEMA trading;
          DROP TABLE market.ticks_2026_09;
          ALTER TABLE market.ticks DETACH PARTITION market.ticks_2026_10;
          ALTER TABLE market.ticks DETACH PARTITION market.ticks_2026_11;
          ALTER TABLE market.ticks ATTACH PARTITION market.ticks_2026_11
            FOR VALUES FROM ('2026-11-01') TO ('2026-11-16');
          ALTER TABLE market.ticks ATTACH PARTITION market.ticks_2027
            FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');
          CREATE TABLE market.positions (
            instrument_id integer PRIMARY KEY, qty numeric NOT NULL DEFAULT 0, note text COLLATE "C"
          );
          CREATE INDEX positions_qty_idx ON market.positions (qty);
          CREATE TABLE market.aa_trades (
            id integer, position_id integer REFERENCES market.positions (instrument_id)
          );
          CREATE TABLE market.quotes (id integer, ts timestamptz NOT NULL, bid numeric)
            PARTITION BY RANGE (ts);
          CREATE TABLE market.a_quotes_2026 PARTITION OF market.quotes
            FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
          ALTER TABLE trading.fills DROP CONSTRAINT fills_order_id_fkey;
          DROP TABLE trading.a_orders`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a column added, dropped, renamed and changed in every way PostgreSQL does in place', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: ['column-added', 'column-removed', 'column-renamed', 'column-changed'],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.orders (
            id integer NOT NULL PRIMARY KEY,
            legacy text,
            note text,
            lot_count integer NOT NULL DEFAULT 1,
            code_text text,
            venue text,
            side_note text NOT NULL,
            rate numeric DEFAULT 1,
            created_at timestamptz DEFAULT now(),
            symbol text,
            ticket_no integer NOT NULL,
            seq2 integer GENERATED ALWAYS AS IDENTITY,
            seq3 integer GENERATED ALWAYS AS IDENTITY,
            amount numeric(10,2) NOT NULL DEFAULT 0,
            price numeric NOT NULL DEFAULT 1,
            qty integer NOT NULL DEFAULT 1,
            fee_total numeric GENERATED ALWAYS AS (price * 2) STORED,
            tag text COLLATE "C",
            label text COLLATE "C"
          )`,
        head: `
          ALTER TABLE trading.orders
            ADD COLUMN memo text,
            ADD COLUMN active boolean NOT NULL DEFAULT true,
            ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY,
            ADD COLUMN total numeric GENERATED ALWAYS AS (price * qty) STORED,
            ADD COLUMN ticket serial,
            ADD COLUMN code text COLLATE "C" NOT NULL DEFAULT 'x',
            DROP COLUMN legacy;
          ALTER TABLE trading.orders RENAME COLUMN note TO remark;
          ALTER TABLE trading.orders
            ALTER COLUMN lot_count TYPE bigint,
            ALTER COLUMN code_text TYPE integer USING code_text::integer,
            ALTER COLUMN venue SET NOT NULL,
            ALTER COLUMN side_note DROP NOT NULL,
            ALTER COLUMN rate DROP DEFAULT,
            ALTER COLUMN created_at SET DEFAULT clock_timestamp(),
            ALTER COLUMN symbol SET DEFAULT 'n/a',
            ALTER COLUMN ticket_no ADD GENERATED BY DEFAULT AS IDENTITY,
            ALTER COLUMN seq2 DROP IDENTITY,
            ALTER COLUMN seq3 SET GENERATED BY DEFAULT,
            ALTER COLUMN amount TYPE numeric(12,2),
            ALTER COLUMN fee_total DROP EXPRESSION,
            ALTER COLUMN tag TYPE text COLLATE "default",
            ALTER COLUMN label TYPE varchar(20) COLLATE "C",
            ALTER COLUMN symbol TYPE text COLLATE "C"`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a constraint and an index added, removed, renamed, made again and changed', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: [
          'constraint-added',
          'constraint-removed',
          'constraint-renamed',
          'constraint-made-again',
          'constraint-changed',
          'index-added',
          'index-removed',
          'index-renamed',
          'index-changed'
        ],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.orders (
            id integer PRIMARY KEY, client_order_id text, created_at timestamptz, qty integer,
            ref text, name text, region text, venue text, dd text
          );
          ALTER TABLE trading.orders ADD CONSTRAINT orders_client_order_id_key UNIQUE (client_order_id);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_ref_key UNIQUE (ref);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_name_key UNIQUE (name);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_dd_key UNIQUE (dd);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_region_chk CHECK (region <> '');
          CREATE INDEX orders_created_at_idx ON trading.orders (created_at);
          CREATE INDEX orders_qty_idx ON trading.orders (qty) WITH (fillfactor = 80);
          CREATE INDEX orders_venue_idx ON trading.orders (venue);
          CREATE INDEX orders_ref_idx ON trading.orders (ref) WITH (fillfactor = 90);
          CREATE INDEX orders_name_idx2 ON trading.orders (name);
          CREATE TABLE trading.fills (
            id integer NOT NULL, order_id integer, qty integer, price numeric, exch text,
            CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id) REFERENCES trading.orders (id),
            CONSTRAINT fills_exch_fkey FOREIGN KEY (exch)
              REFERENCES trading.orders (client_order_id),
            CONSTRAINT fills_qty_check CHECK (qty > 0),
            CONSTRAINT fills_price_check CHECK (price > 0) NOT VALID
          );
          CREATE INDEX fills_exch_idx ON trading.fills (exch)`,
        head: `
          ALTER TABLE trading.fills ADD PRIMARY KEY (id);
          ALTER TABLE trading.fills ADD CONSTRAINT fills_exch_key UNIQUE (exch);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_qty_check CHECK (qty >= 0);
          ALTER TABLE trading.orders ADD CONSTRAINT orders_venue_fkey
            FOREIGN KEY (venue) REFERENCES trading.orders (client_order_id);
          ALTER TABLE trading.orders DROP CONSTRAINT orders_region_chk;
          ALTER TABLE trading.orders RENAME CONSTRAINT orders_name_key TO orders_name_uq;
          ALTER TABLE trading.orders
            DROP CONSTRAINT orders_ref_key, ADD CONSTRAINT orders_ref_uq UNIQUE (ref);
          ALTER TABLE trading.orders
            DROP CONSTRAINT orders_dd_key, ADD CONSTRAINT orders_dd_key UNIQUE (dd) DEFERRABLE;
          ALTER TABLE trading.fills
            DROP CONSTRAINT fills_order_id_fkey,
            ADD CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id)
              REFERENCES trading.orders (id) ON DELETE CASCADE;
          ALTER TABLE trading.fills VALIDATE CONSTRAINT fills_price_check;
          ALTER TABLE trading.fills
            DROP CONSTRAINT fills_qty_check,
            ADD CONSTRAINT fills_qty_check CHECK (qty > 0) NOT VALID;
          ALTER TABLE trading.fills ALTER CONSTRAINT fills_exch_fkey DEFERRABLE INITIALLY DEFERRED;
          CREATE INDEX fills_order_id_idx ON trading.fills (order_id);
          DROP INDEX trading.orders_venue_idx;
          ALTER INDEX trading.orders_name_idx2 RENAME TO orders_name_idx;
          DROP INDEX trading.orders_created_at_idx;
          CREATE INDEX orders_created_at_idx ON trading.orders (created_at, id);
          ALTER INDEX trading.orders_ref_idx SET (fillfactor = 70);
          ALTER INDEX trading.orders_qty_idx RESET (fillfactor)`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes two labels added before an existing one, and labels dropped with a column and on a partitioned table', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: ['enum-label-added', 'enum-label-removed', 'column-removed'],
        base: `
          CREATE SCHEMA ref;
          CREATE TYPE ref.level AS ENUM ('high');
          CREATE TYPE ref.shade AS ENUM ('red', 'green', 'blue');
          CREATE TYPE ref.grade AS ENUM ('a', 'b', 'c');
          CREATE TABLE ref.paints (id integer, shade ref.shade, tint ref.shade);
          CREATE TABLE ref.marks (id integer, ts timestamptz NOT NULL, grade ref.grade NOT NULL)
            PARTITION BY RANGE (ts);
          CREATE TABLE ref.marks_2026 PARTITION OF ref.marks
            FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')`,
        head: `
          ALTER TYPE ref.level ADD VALUE 'low' BEFORE 'high';
          ALTER TYPE ref.level ADD VALUE 'mid' AFTER 'low';
          ALTER TYPE ref.shade RENAME TO shade_old;
          CREATE TYPE ref.shade AS ENUM ('red', 'green');
          ALTER TABLE ref.paints DROP COLUMN shade;
          ALTER TABLE ref.paints
            ALTER COLUMN tint TYPE ref.shade USING tint::text::ref.shade;
          DROP TYPE ref.shade_old;
          ALTER TYPE ref.grade RENAME TO grade_old;
          CREATE TYPE ref.grade AS ENUM ('a', 'b');
          ALTER TABLE ref.marks ALTER COLUMN grade TYPE ref.grade USING grade::text::ref.grade;
          DROP TYPE ref.grade_old`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a foreign key and the primary key it points at dropped together', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: ['constraint-removed'],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.accounts (id integer CONSTRAINT accounts_pkey PRIMARY KEY);
          CREATE TABLE trading.entries (
            id integer, account_id integer,
            CONSTRAINT entries_account_fkey FOREIGN KEY (account_id)
              REFERENCES trading.accounts (id)
          )`,
        head: `
          ALTER TABLE trading.entries DROP CONSTRAINT entries_account_fkey;
          ALTER TABLE trading.accounts DROP CONSTRAINT accounts_pkey`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a column added on a partitioned table, which its partitions get too', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: ['column-added'],
        base: `
          CREATE SCHEMA market;
          CREATE TABLE market.ticks (id integer, ts timestamptz NOT NULL) PARTITION BY RANGE (ts);
          CREATE TABLE market.ticks_2026 PARTITION OF market.ticks
            FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')`,
        head: `ALTER TABLE market.ticks ADD COLUMN venue text NOT NULL DEFAULT 'x'`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('says it cannot write two columns swapping names, and runs the rest', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: ['column-renamed'],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.pairs (id integer, a text, b text, c text)`,
        head: `
          ALTER TABLE trading.pairs RENAME COLUMN a TO tmp;
          ALTER TABLE trading.pairs RENAME COLUMN b TO a;
          ALTER TABLE trading.pairs RENAME COLUMN tmp TO b;
          ALTER TABLE trading.pairs RENAME COLUMN c TO d`
      };

      const proof = await proves(input);

      expect(proof.kinds).toEqual(['column-renamed']);
      expect(proof.unwritten).toEqual([
        `${CANNOT_WRITE}the name b is held by another column when this rename runs, which a drop or a rename of that column frees only later`,
        `${CANNOT_WRITE}the name a is held by another column when this rename runs, which a drop or a rename of that column frees only later`
      ]);
      expect(proof.differences).toEqual([]);
    });

    test('makes the checks of a partitioned table changed once, and writes none for its partition', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: [
          'constraint-added',
          'constraint-removed',
          'constraint-renamed',
          'constraint-changed'
        ],
        base: `
          CREATE SCHEMA market;
          CREATE TABLE market.ticks (
            id integer, ts timestamptz NOT NULL, qty integer, px integer, vol integer,
            CONSTRAINT ticks_px_chk CHECK (px > 0),
            CONSTRAINT ticks_vol_chk CHECK (vol > 0),
            CONSTRAINT ticks_id_chk CHECK (id > 0)
          ) PARTITION BY RANGE (ts);
          CREATE TABLE market.ticks_2026 PARTITION OF market.ticks
            FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')`,
        head: `
          ALTER TABLE market.ticks ADD CONSTRAINT ticks_qty_chk CHECK (qty > 0);
          ALTER TABLE market.ticks DROP CONSTRAINT ticks_px_chk;
          ALTER TABLE market.ticks RENAME CONSTRAINT ticks_vol_chk TO ticks_volume_chk;
          ALTER TABLE market.ticks DROP CONSTRAINT ticks_id_chk,
            ADD CONSTRAINT ticks_id_chk CHECK (id > 1)`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a column made again as a generated one, in two databases', async () => {
      const input: Case = {
        sameDatabase: false,
        kinds: ['column-changed'],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.orders (
            id integer,
            price numeric NOT NULL DEFAULT 1,
            qty integer NOT NULL DEFAULT 1,
            plain_to_gen numeric,
            notional numeric GENERATED ALWAYS AS (price * qty) STORED,
            total numeric GENERATED ALWAYS AS (price + qty) STORED
          )`,
        head: `
          ALTER TABLE trading.orders
            DROP COLUMN plain_to_gen,
            ADD COLUMN plain_to_gen numeric GENERATED ALWAYS AS (price * 3) STORED;
          ALTER TABLE trading.orders
            DROP COLUMN notional,
            ADD COLUMN notional numeric GENERATED ALWAYS AS (price * qty * 2) STORED`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('cannot make a table partitioned in place and says so in a comment', async () => {
      const first = await freshDatabase();
      await first.sql.query(
        'CREATE TABLE candles (id integer, ts timestamptz NOT NULL); CREATE TABLE other (id integer)'
      );
      const second = await freshDatabase();
      await second.sql.query(
        `CREATE TABLE candles (id integer, ts timestamptz NOT NULL) PARTITION BY RANGE (ts);
         CREATE TABLE other (id integer)`
      );
      const before = await snapshotOf(first.connection);
      const after = await snapshotOf(second.connection);

      const changes = changesAcross(before, after);
      const script = sqlScript(changes, { before, after, major: first.connection.major });

      expect(changes.map((change) => change.type)).toEqual(['table-kind-changed']);
      expect(script).toEqual([
        `${CANNOT_WRITE}PostgreSQL cannot make the table candles partitioned in place`
      ]);
    });

    test('cannot change the key of a partitioned table in place and says so in a comment', async () => {
      const first = await freshDatabase();
      await first.sql.query(
        'CREATE TABLE candles (id integer, ts timestamptz NOT NULL) PARTITION BY RANGE (ts)'
      );
      const second = await freshDatabase();
      await second.sql.query(
        'CREATE TABLE candles (id integer, ts timestamptz NOT NULL) PARTITION BY LIST (id)'
      );
      const before = await snapshotOf(first.connection);
      const after = await snapshotOf(second.connection);

      const changes = changesAcross(before, after);
      const script = sqlScript(changes, { before, after, major: first.connection.major });

      expect(changes.map((change) => change.type)).toEqual(['partition-key-changed']);
      expect(script).toEqual([
        `${CANNOT_WRITE}PostgreSQL cannot change the key of the table candles to LIST (id) in place`
      ]);
    });
  },
  { versions: 'every' }
);

describePostgres(
  'the SQL of the changes PostgreSQL 18 adds',
  () => {
    test('makes a virtual column, a NOT NULL that is NOT VALID and a key NOT ENFORCED', async () => {
      const input: Case = {
        sameDatabase: true,
        kinds: [
          'column-added',
          'column-removed',
          'column-changed',
          'constraint-added',
          'constraint-changed'
        ],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.orders (
            id integer PRIMARY KEY, price numeric, qty integer, note text, venue text,
            vcol numeric GENERATED ALWAYS AS (price * 2) VIRTUAL,
            v2 numeric GENERATED ALWAYS AS (price * 3) VIRTUAL
          );
          ALTER TABLE trading.orders ADD NOT NULL venue NOT VALID;
          CREATE TABLE trading.fills (
            id integer, order_id integer, qty integer,
            CONSTRAINT fills_order_id_fkey FOREIGN KEY (order_id)
              REFERENCES trading.orders (id) NOT ENFORCED,
            CONSTRAINT fills_other_fkey FOREIGN KEY (order_id) REFERENCES trading.orders (id)
          )`,
        head: `
          ALTER TABLE trading.orders ADD NOT NULL note NOT VALID;
          ALTER TABLE trading.orders ALTER COLUMN venue SET NOT NULL;
          ALTER TABLE trading.orders ADD COLUMN extra text, ADD NOT NULL extra NOT VALID;
          ALTER TABLE trading.orders
            ADD COLUMN vnew numeric GENERATED ALWAYS AS (price * 4) VIRTUAL;
          ALTER TABLE trading.orders ALTER COLUMN vcol SET EXPRESSION AS (price * 5);
          ALTER TABLE trading.orders DROP COLUMN v2;
          ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey ENFORCED;
          ALTER TABLE trading.fills ALTER CONSTRAINT fills_other_fkey NOT ENFORCED;
          ALTER TABLE trading.fills
            ADD CONSTRAINT fills_qty_check CHECK (qty > 0) NOT ENFORCED`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });

    test('makes a virtual column again, in two databases, as plain, as stored and as another', async () => {
      const input: Case = {
        sameDatabase: false,
        kinds: ['column-changed'],
        base: `
          CREATE SCHEMA trading;
          CREATE TABLE trading.orders (
            id integer, price numeric,
            vp numeric GENERATED ALWAYS AS (price * 2) VIRTUAL,
            vs numeric GENERATED ALWAYS AS (price * 3) VIRTUAL,
            sv numeric GENERATED ALWAYS AS (price * 4) STORED
          )`,
        head: `
          ALTER TABLE trading.orders DROP COLUMN vp, ADD COLUMN vp numeric;
          ALTER TABLE trading.orders
            DROP COLUMN vs, ADD COLUMN vs numeric GENERATED ALWAYS AS (price * 3) STORED;
          ALTER TABLE trading.orders
            DROP COLUMN sv, ADD COLUMN sv numeric GENERATED ALWAYS AS (price * 4) VIRTUAL`
      };

      expect(await proves(input)).toEqual(provedBy(input));
    });
  },
  { versions: 'every', from: 18 }
);
