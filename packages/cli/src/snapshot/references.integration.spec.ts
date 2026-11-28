// What a snapshot's references are, measured on PostgreSQL 15 to 18: each kind of reference from a
// compared schema onto one that is not compared, made on a fresh database with a hand-made `auth`
// schema and an `extensions` schema that extensions are installed into, as Supabase's image has
// them; what is left out; and that every dependency record into a schema not compared is either a
// reference or one the rules name as left out. The facts PostgreSQL records differently from what
// one would expect are stated by the tests that find them (as of 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { coveredBy, FOREIGN, referencesIn, say } from './references.fixtures.ts';

// The references, each said as a line, of a fresh database after the statements given ran
async function referencesAfter(statements: string, compared?: string[]): Promise<string[]> {
  const { connection, sql } = await freshDatabase();
  await sql.query(statements);
  return (await referencesIn(connection, compared)).map(say);
}

describePostgres(
  'the references of a snapshot',
  () => {
    describe('a foreign key', () => {
      test('is one reference to the table and its column, whose two dependency records are one', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.profiles (id int PRIMARY KEY, user_id int REFERENCES auth.users (id))`);

        expect(lines).toEqual([
          'foreign_key public.profiles (user_id) profiles_user_id_fkey -> auth: users / id'
        ]);
      });

      test('of several columns is one reference with the referenced columns as one part, in the key’s order', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.orders (a int, b int,
            FOREIGN KEY (b, a) REFERENCES auth.users (tenant_id, id))`);

        expect(lines).toEqual([
          'foreign_key public.orders (b, a) orders_b_a_fkey -> auth: users / (tenant_id, id)'
        ]);
      });

      test('between two columns of an extension’s type refers to the type’s equality operator, as the key’s own', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.a (h extensions.citext UNIQUE);
          CREATE TABLE public.b (h extensions.citext REFERENCES public.a (h))`);

        expect(lines).toEqual([
          'foreign_key public.b (h) b_h_fkey -> extensions: =(extensions.citext, extensions.citext)',
          'column_type public.a (h) -> extensions: citext',
          'column_type public.b (h) -> extensions: citext',
          'index public.a a_h_key -> extensions: citext_ops'
        ]);
      });

      test('to a table of a compared schema is no reference', async () => {
        const lines = await referencesAfter(
          `CREATE SCHEMA app;
          CREATE TABLE app.accounts (id int PRIMARY KEY);
          CREATE TABLE public.orders (account_id int REFERENCES app.accounts (id))`,
          ['public', 'app']
        );

        expect(lines).toEqual([]);
      });
    });

    describe('a column’s type', () => {
      test('is the enum of another schema', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.t (r auth.role)`);

        expect(lines).toEqual(['column_type public.t (r) -> auth: role']);
      });

      test('is a type an extension installed there', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (c extensions.citext)`
        );

        expect(lines).toEqual(['column_type public.t (c) -> extensions: citext']);
      });

      test('is an array, which refers through its element type', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (cs extensions.citext[])`
        );

        expect(lines).toEqual(['column_type public.t (cs) -> extensions: citext']);
      });

      test('is a domain of a compared schema, which refers through its base type, and so does a domain of that domain and an array of it', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE DOMAIN public.handle AS extensions.citext;
          CREATE DOMAIN public.nickname AS public.handle;
          CREATE TABLE public.t (h public.handle, n public.nickname, hs public.handle[])`);

        expect(lines).toEqual([
          'column_type public.t (h) -> extensions: citext',
          'column_type public.t (hs) -> extensions: citext',
          'column_type public.t (n) -> extensions: citext'
        ]);
      });

      test('is a domain of a schema not compared, which is the target itself, not its base type', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.t (s auth.slug)`);

        expect(lines).toEqual(['column_type public.t (s) -> auth: slug']);
      });

      test('is a domain of another schema over an array, which is the target itself, not the element', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.t (i auth.ints)`);

        expect(lines).toEqual(['column_type public.t (i) -> auth: ints']);
      });

      test('is a domain of a compared schema over an array, which refers through the element type', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE DOMAIN public.cits AS extensions.citext[];
          CREATE TABLE public.t (c public.cits)`);

        expect(lines).toEqual(['column_type public.t (c) -> extensions: citext']);
      });

      test('with NOT NULL is one reference, as the constraint of a NOT NULL refers to nothing', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (s auth.slug NOT NULL)`
        );

        expect(lines).toEqual(['column_type public.t (s) -> auth: slug']);
      });

      test('is a composite type', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.t (p auth.pair)`);

        expect(lines).toEqual(['column_type public.t (p) -> auth: pair']);
      });

      test('is a range type', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.t (s auth.span)`);

        expect(lines).toEqual(['column_type public.t (s) -> auth: span']);
      });
    });

    describe('a default', () => {
      test('calling a function of another schema refers to the function with its argument types', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (a int DEFAULT auth.uid(), b int DEFAULT auth.double(1))`
        );

        expect(lines).toEqual([
          'default public.t (b) -> auth: double(integer)',
          'default public.t (a) -> auth: uid()'
        ]);
      });

      test('calling one of two overloads refers to that one, and an argument type of another schema is written with its schema', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (a int DEFAULT auth.double(1), b bigint DEFAULT auth.double(1::bigint),
            s int DEFAULT auth.pick('x'::auth.slug, 1))`);

        expect(lines).toEqual([
          'default public.t (b) -> auth: double(bigint)',
          'default public.t (a) -> auth: double(integer)',
          'default public.t (s) -> auth: pick(auth.slug, integer)',
          'default public.t (s) -> auth: slug'
        ]);
      });

      test('using a sequence of another schema refers to the sequence', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (n int DEFAULT nextval('auth.counter'))`
        );

        expect(lines).toEqual(['default public.t (n) -> auth: counter']);
      });
    });

    describe('a generated column', () => {
      test('stored, calling an immutable function of another schema, refers to the function', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (a int, g int GENERATED ALWAYS AS (auth.double(a)) STORED)`
        );

        expect(lines).toEqual(['generated_expression public.t (g) -> auth: double(integer)']);
      });

      test('stored, using a text search configuration of another schema, refers to the configuration', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text,
            v tsvector GENERATED ALWAYS AS (to_tsvector('auth.words'::regconfig, tx)) STORED)`);

        expect(lines).toEqual(['generated_expression public.t (v) -> auth: words']);
      });
    });

    describe('a collation', () => {
      test('of a column from another schema is a reference of the column', async () => {
        const lines = await referencesAfter(
          `${FOREIGN} CREATE TABLE public.t (tx text COLLATE auth.fold)`
        );

        expect(lines).toEqual(['collation public.t (tx) -> auth: fold']);
      });
    });

    describe('a check constraint', () => {
      test('calling a function of another schema is a reference of the table, named by the constraint', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text, CONSTRAINT t_slug CHECK (auth.is_slug(tx)))`);

        expect(lines).toEqual(['check public.t t_slug -> auth: is_slug(text)']);
      });

      test('using an operator of another schema refers to the operator with the types of its two sides', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text, CONSTRAINT t_op CHECK (tx OPERATOR(extensions.%) 'x'))`);

        expect(lines).toEqual(['check public.t t_op -> extensions: %(text, text)']);
      });

      test('casting to an array type of another schema refers to the element type’s name', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text[], CONSTRAINT t_arr CHECK (tx::auth.role[] IS NOT NULL))`);

        expect(lines).toEqual(['check public.t t_arr -> auth: role']);
      });

      test('casting to a type of another schema refers to the type', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text, CONSTRAINT t_cast CHECK (tx::extensions.citext = 'x'))`);

        expect(lines).toEqual(['check public.t t_cast -> extensions: citext']);
      });
    });

    describe('an index', () => {
      test('with an operator class of another schema refers to the operator class, by its name', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text);
          CREATE INDEX t_trgm ON public.t USING gin (tx extensions.gin_trgm_ops)`);

        expect(lines).toEqual(['index public.t t_trgm -> extensions: gin_trgm_ops']);
      });

      test('with a collation of another schema refers to the collation', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text);
          CREATE INDEX t_fold ON public.t (tx COLLATE auth.fold)`);

        expect(lines).toEqual(['index public.t t_fold -> auth: fold']);
      });

      test('on an expression calling a function of another schema refers to the function', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (a int);
          CREATE INDEX t_double ON public.t ((auth.double(a)))`);

        expect(lines).toEqual(['index public.t t_double -> auth: double(integer)']);
      });

      test('with a predicate calling a function of another schema refers to the function', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (a int, tx text);
          CREATE INDEX t_slug ON public.t (a) WHERE auth.is_slug(tx)`);

        expect(lines).toEqual(['index public.t t_slug -> auth: is_slug(text)']);
      });

      test('of two access methods on one operator class name refers to the operator class by that name, one target for both', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (c extensions.citext);
          CREATE INDEX t_btree ON public.t USING btree (c);
          CREATE INDEX t_hash ON public.t USING hash (c)`);

        expect(lines).toEqual([
          'column_type public.t (c) -> extensions: citext',
          'index public.t t_btree -> extensions: citext_ops',
          'index public.t t_hash -> extensions: citext_ops'
        ]);
      });

      test('a unique constraint makes, on a column of another schema’s type, refers to the type’s operator class, named by the constraint', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (c extensions.citext, CONSTRAINT t_unique UNIQUE (c))`);

        expect(lines).toEqual([
          'column_type public.t (c) -> extensions: citext',
          'index public.t t_unique -> extensions: citext_ops'
        ]);
      });
    });

    // PostgreSQL records no dependency of an exclusion constraint on its operator, only its index's
    // on the operator class (and on the collation of the column), so the operator class is the
    // reference, as of an index a unique constraint makes, named by the constraint
    describe('an exclusion constraint', () => {
      test('using an operator class of another schema refers to the operator class, named by the constraint', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text,
            CONSTRAINT t_excl EXCLUDE USING gist (tx extensions.gist_trgm_ops
              WITH OPERATOR(extensions.%)))`);

        expect(lines).toEqual(['index public.t t_excl -> extensions: gist_trgm_ops']);
      });
    });

    describe('a table', () => {
      test('that is a partition of a parent in another schema is a partition reference', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.events_1 PARTITION OF auth.events FOR VALUES FROM (0) TO (10)`);

        expect(lines).toEqual(['partition public.events_1 -> auth: events']);
      });

      test('that inherits from a table in another schema is an inherits reference', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.child (extra int) INHERITS (auth.base)`);

        expect(lines).toEqual(['inherits public.child -> auth: base']);
      });

      test('that is typed by a type of another schema is a table_type reference', async () => {
        const lines = await referencesAfter(`${FOREIGN} CREATE TABLE public.typed OF auth.pair`);

        expect(lines).toEqual(['table_type public.typed -> auth: pair']);
      });

      test('that is a partitioned table’s partition or an INHERITS child refers through its parent only: the columns, defaults, checks and keys it received are not its own', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.events (id int, c extensions.citext, tx text,
            f int DEFAULT auth.uid(), u int REFERENCES auth.users (id),
            CONSTRAINT events_slug CHECK (auth.is_slug(tx))) PARTITION BY RANGE (id);
          CREATE TABLE public.events_1 PARTITION OF public.events FOR VALUES FROM (0) TO (10);
          CREATE TABLE public.events_2 PARTITION OF public.events FOR VALUES FROM (10) TO (20);
          CREATE TABLE public.base (c extensions.citext, tx text,
            CONSTRAINT base_slug CHECK (auth.is_slug(tx)));
          CREATE TABLE public.kid (extra int) INHERITS (public.base)`);

        expect(lines).toEqual([
          'check public.base base_slug -> auth: is_slug(text)',
          'check public.events events_slug -> auth: is_slug(text)',
          'default public.events (f) -> auth: uid()',
          'foreign_key public.events (u) events_u_fkey -> auth: users / id',
          'column_type public.base (c) -> extensions: citext',
          'column_type public.events (c) -> extensions: citext'
        ]);
      });
    });

    describe('what is left out', () => {
      test('an identity column’s and a serial column’s own sequence refer to nothing', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (id serial PRIMARY KEY, n int GENERATED ALWAYS AS IDENTITY)`);

        expect(lines).toEqual([]);
      });

      test('a table an extension owns refers to nothing, whatever it refers to', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.owned (c extensions.citext, u int REFERENCES auth.users (id));
          ALTER EXTENSION pg_trgm ADD TABLE public.owned`);

        expect(lines).toEqual([]);
      });

      test('an object of PostgreSQL’s own schemas or bfloo’s is never a target', async () => {
        const lines = await referencesAfter(`
          CREATE SCHEMA bfloo;
          CREATE TYPE bfloo.kind AS ENUM ('a');
          CREATE TABLE public.t (k bfloo.kind, at timestamptz DEFAULT now(), i inet, tx text,
            CONSTRAINT t_len CHECK (length(tx) > 0))`);

        expect(lines).toEqual([]);
      });

      test('a migration tool’s bookkeeping table and a table of bfloo’s own, when its schema is given, refer to nothing', async () => {
        const lines = await referencesAfter(
          `${FOREIGN}
          CREATE SCHEMA bfloo;
          CREATE TABLE public.schema_migrations (c extensions.citext, u int REFERENCES auth.users (id));
          CREATE TABLE bfloo.state (c extensions.citext, u int REFERENCES auth.users (id))`,
          ['public', 'bfloo']
        );

        expect(lines).toEqual([]);
      });

      test('a table of a compared schema is no target, and a reference to a second compared schema is none', async () => {
        const lines = await referencesAfter(
          `CREATE SCHEMA app;
          CREATE TYPE app.role AS ENUM ('a');
          CREATE TABLE app.t (r app.role);
          CREATE TABLE public.u (r app.role)`,
          ['public', 'app']
        );

        expect(lines).toEqual([]);
      });
    });

    // One object of every kind above in one database, and every dependency record PostgreSQL holds
    // for an object the snapshot reads, found by the test's own query over `pg_depend`: each that
    // points into a schema not compared is a reference, or one the rules leave out. Left out:
    // deptype `i` and `e` (not selected), a table an extension owns (none here), and the record of
    // a foreign key onto the referenced key's index, which is the same reference as its columns
    describe('every dependency record into a schema not compared', () => {
      test('is a reference or one the rules name as left out', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${FOREIGN}
          CREATE DOMAIN public.handle AS extensions.citext;
          CREATE TABLE public.t (
            id serial PRIMARY KEY, n int GENERATED ALWAYS AS IDENTITY,
            uid int REFERENCES auth.users (id), a int, b int,
            r auth.role, cs extensions.citext[], h public.handle, p auth.pair, s auth.span, d auth.slug,
            f int DEFAULT auth.uid(), q int DEFAULT nextval('auth.counter'),
            g int GENERATED ALWAYS AS (auth.double(id)) STORED,
            tx text COLLATE auth.fold,
            CONSTRAINT t_multi FOREIGN KEY (b, a) REFERENCES auth.users (tenant_id, id),
            CONSTRAINT t_slug CHECK (auth.is_slug(tx)),
            CONSTRAINT t_excl EXCLUDE USING gist (tx extensions.gist_trgm_ops
              WITH OPERATOR(extensions.%)),
            CONSTRAINT t_unique UNIQUE (cs)
          );
          CREATE INDEX t_trgm ON public.t USING gin (tx extensions.gin_trgm_ops);
          CREATE INDEX t_double ON public.t ((auth.double(a)));
          CREATE INDEX t_partial ON public.t (a) WHERE auth.is_slug(tx);
          CREATE TABLE public.events_1 PARTITION OF auth.events FOR VALUES FROM (0) TO (10);
          CREATE TABLE public.child (extra int) INHERITS (auth.base);
          CREATE TABLE public.typed OF auth.pair`);

        // 1. The keys the references cover
        const covered = coveredBy(await referencesIn(connection));

        // 2. The dependency records of the objects the snapshot reads (tables, columns, defaults,
        // constraints, indexes) into a schema that is neither compared nor PostgreSQL's
        const records = await sql.query<{ identity: string; target: string; referrer: string }>(
          `WITH read AS (
             SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
               AND c.relkind IN ('r', 'p', 'i', 'I')
           )
           SELECT (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).identity AS identity,
             (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).type AS target,
             (pg_identify_object(d.classid, d.objid, d.objsubid)).type AS referrer
           FROM pg_depend d
           WHERE d.deptype IN ('n', 'a')
             AND ((d.classid = 'pg_class'::regclass AND d.objid IN (SELECT oid FROM read))
               OR (d.classid = 'pg_attrdef'::regclass AND d.objid IN (
                    SELECT a.oid FROM pg_attrdef a WHERE a.adrelid IN (SELECT oid FROM read)))
               OR (d.classid = 'pg_constraint'::regclass AND d.objid IN (
                    SELECT k.oid FROM pg_constraint k WHERE k.conrelid IN (SELECT oid FROM read))))
             AND (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).schema
               NOT IN ('public', 'pg_catalog', 'information_schema')`
        );

        // 3. The records that no reference covers, the key's index of a foreign key aside
        const unexplained = records.rows
          .filter((row) => !(row.target === 'index' && row.referrer === 'table constraint'))
          .map((row) =>
            row.identity
              .replaceAll('pg_catalog.', '')
              .replace(/ USING \w+$/, '')
              .replace(/\[\]$/, '')
          )
          .filter((identity) => !covered.has(identity));

        expect({ unexplained, records: records.rows.length > 0 }).toEqual({
          unexplained: [],
          records: true
        });
      });

      // The test above cannot see a record whose target has no schema (its `NOT IN` is NULL for
      // one), and the query drops them: this one lists them, and holds the classes they may be
      test('that points at an object with no schema is only of a class the rules leave out', async () => {
        const { sql } = await freshDatabase();
        await sql.query(`${FOREIGN}
          CREATE TABLE public.t (id int PRIMARY KEY, n int DEFAULT 'auth'::regnamespace::oid::int,
            tx text, CONSTRAINT t_slug CHECK (auth.is_slug(tx)));
          CREATE INDEX t_hash ON public.t USING hash (tx);
          CREATE TABLE public.events (id int) PARTITION BY RANGE (id)`);

        const records = await sql.query<{ target: string }>(
          `WITH read AS (
             SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
               AND c.relkind IN ('r', 'p', 'i', 'I')
           )
           SELECT DISTINCT (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).type AS target
           FROM pg_depend d
           WHERE d.deptype IN ('n', 'a')
             AND ((d.classid = 'pg_class'::regclass AND d.objid IN (SELECT oid FROM read))
               OR (d.classid = 'pg_attrdef'::regclass AND d.objid IN (
                    SELECT a.oid FROM pg_attrdef a WHERE a.adrelid IN (SELECT oid FROM read)))
               OR (d.classid = 'pg_constraint'::regclass AND d.objid IN (
                    SELECT k.oid FROM pg_constraint k WHERE k.conrelid IN (SELECT oid FROM read))))
             AND (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).schema IS NULL
           ORDER BY 1`
        );

        // The classes with no schema that PostgreSQL 15 to 18 record here: the schema a constant
        // names, and the access method of a table or an index
        expect(
          records.rows.map((row) => row.target).filter((target) => target !== 'schema')
        ).toEqual([]);
      });
    });
  },
  { versions: 'every' }
);

describePostgres(
  'the references of a snapshot, PostgreSQL 18’s kinds',
  () => {
    // The two things 18 adds that bear on a reference, measured: a virtual generated column may
    // not use a function or a type of its own, so only its collation can refer to another schema,
    // and a NOT ENFORCED constraint records the same dependencies as an enforced one
    describe('a virtual generated column', () => {
      test('refuses a function and a type of another schema, so only its collation refers', async () => {
        const { connection, sql } = await freshDatabase();
        await sql.query(`${FOREIGN} CREATE TABLE public.t (a int, tx text)`);

        await expect(
          sql.query(
            'ALTER TABLE public.t ADD COLUMN v int GENERATED ALWAYS AS (auth.double(a)) VIRTUAL'
          )
        ).rejects.toThrow('user-defined function');
        await expect(
          sql.query(
            'ALTER TABLE public.t ADD COLUMN v extensions.citext GENERATED ALWAYS AS (tx::extensions.citext) VIRTUAL'
          )
        ).rejects.toThrow('user-defined type');

        await sql.query(
          'ALTER TABLE public.t ADD COLUMN v text COLLATE auth.fold GENERATED ALWAYS AS (tx) VIRTUAL'
        );

        expect((await referencesIn(connection)).map(say)).toEqual([
          'collation public.t (v) -> auth: fold'
        ]);
      });
    });

    describe('a NOT ENFORCED constraint', () => {
      test('is a reference like an enforced one: a check and a foreign key', async () => {
        const lines = await referencesAfter(`${FOREIGN}
          CREATE TABLE public.t (tx text, u int,
            CONSTRAINT t_slug CHECK (auth.is_slug(tx)) NOT ENFORCED,
            CONSTRAINT t_user FOREIGN KEY (u) REFERENCES auth.users (id) NOT ENFORCED)`);

        expect(lines).toEqual([
          'check public.t t_slug -> auth: is_slug(text)',
          'foreign_key public.t (u) t_user -> auth: users / id'
        ]);
      });
    });
  },
  { versions: 'every', from: 18 }
);
