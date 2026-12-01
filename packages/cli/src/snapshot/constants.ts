// The settings of a snapshot: what its read covers and what it does not, the session settings it
// pins so definitions print the same everywhere, the namespace bfloo keeps its own tables in, the
// schemas no one lists, and the migration tools' bookkeeping tables that every comparison leaves
// out (as of 2026-11-23)

import type {
  BookkeepingTable,
  PrintSetting,
  ReferenceKindRow,
  SnapshotScopeItem
} from './types.ts';

/**
 * What a snapshot reads (as of 2026-11-23), in the order a report says it: tables, with the
 * partitions they are made of, their columns, constraints and indexes, and enum types. Each is a
 * query of `read.ts` (`TABLES`, `COLUMNS`, `CONSTRAINTS`, `INDEXES` and `ENUMS`, in
 * `catalog.ts`); the review and gate records name these and the reports say them, and
 * `how-it-works.md`'s section on the snapshot holds the same list (held by a spec). The three
 * things PostgreSQL 18 adds are read under two of these words, not as items of their own (as of
 * 2026-11-25): a column's generation kind (stored or virtual) and the validity of its NOT NULL
 * under `columns`, and whether a constraint is enforced under `constraints`.
 */
export const SNAPSHOT_CHECKED: readonly SnapshotScopeItem[] = [
  { word: 'tables', name: 'tables' },
  { word: 'columns', name: 'columns' },
  { word: 'constraints', name: 'constraints' },
  { word: 'indexes', name: 'indexes' },
  { word: 'enum types', name: 'enum_types' }
];

/**
 * What a snapshot does not read (as of 2026-11-30), in the order a report says it: no query of
 * the snapshot reads the definition of a view, a function, a trigger, a sequence, a domain, a
 * composite type, a range type, a row-security policy, a role, a grant or a row (a function, a
 * sequence or a domain is read only as the name of what a reference points at: a domain is
 * followed only to name what a column's type refers to, and its own default and checks are not
 * read). `ENUMS` is the one query of a type's definition (`typtype = 'e'`), so the other kinds
 * of user-defined type (`typtype` `d`, `c` and `r`) are left out. A migration that changes only
 * these produces no finding, so a pass says nothing of them. Shaped as `SNAPSHOT_CHECKED`, for
 * what is not covered.
 */
export const SNAPSHOT_NOT_CHECKED: readonly SnapshotScopeItem[] = [
  { word: 'views', name: 'views' },
  { word: 'functions', name: 'functions' },
  { word: 'triggers', name: 'triggers' },
  { word: 'sequences', name: 'sequences' },
  { word: 'domains', name: 'domains' },
  { word: 'composite types', name: 'composite_types' },
  { word: 'range types', name: 'range_types' },
  { word: 'policies', name: 'policies' },
  { word: 'roles', name: 'roles' },
  { word: 'grants', name: 'grants' },
  { word: 'rows', name: 'rows' }
];

/**
 * The session settings the snapshot read pins, so a definition prints the same whoever reads it
 * and wherever it is stored (as of 2026-11-13, measured on PostgreSQL 16 against `pg_get_expr`,
 * `format_type`, `pg_get_constraintdef` and `pg_get_indexdef`). A role or a database may set any of
 * them, and the gate compares what is printed, as text, across servers. Each setting is pinned to
 * PostgreSQL's built-in default, and the time zone to UTC.
 *
 * `extra_float_digits` shows only on a float constant of more than 15 significant digits.
 * `lc_monetary` is pinned from PostgreSQL's documentation of the money type, not from a
 * measurement, as the test server has one locale (as of 2026-11-13).
 *
 * Left unpinned: `lc_time`, `lc_numeric`, `xmloption` and `default_text_search_config`, which
 * change nothing those four functions print; and `client_encoding`, because `pg` sends `UTF8` in
 * its startup message, which wins over a role's or a database's setting.
 */
export const PRINT_SETTINGS: readonly PrintSetting[] = [
  {
    name: 'TimeZone',
    value: 'UTC',
    changes: "a timestamptz constant: '2026-01-01 00:00:00+00' or '2025-12-31 19:00:00-05'"
  },
  {
    name: 'DateStyle',
    value: 'ISO, MDY',
    changes: "a date or timestamp constant: '2026-03-04' or '04/03/2026'"
  },
  {
    name: 'IntervalStyle',
    value: 'postgres',
    changes: "an interval constant: '1 day 02:00:00' or 'P1DT2H'"
  },
  {
    name: 'bytea_output',
    value: 'hex',
    changes: 'a bytea constant, as hex digits or as escaped octal bytes'
  },
  {
    name: 'quote_all_identifiers',
    value: 'off',
    changes: 'every name in a definition, quoted only when it needs it or always'
  },
  {
    name: 'standard_conforming_strings',
    value: 'on',
    changes: 'a backslash in a string constant, written once or doubled'
  },
  {
    name: 'extra_float_digits',
    value: '1',
    changes: "a float constant: '0.30000000000000004' or '0.3'"
  },
  {
    name: 'lc_monetary',
    value: 'C',
    changes: "a money constant: '$1,234.50' or '1.234,50 €'"
  }
];

/** The namespace of bfloo's own tables (managed mode, later); every table in it is left out. */
export const BFLOO_NAMESPACE = 'bfloo';

/**
 * The schemas no one lists, as the schemas of a database are read (as of 2026-11-28): the names
 * left out and the prefix left out. `information_schema` and bfloo's own namespace are left out by
 * name; PostgreSQL reserves the `pg_` prefix to itself (`pg_catalog`, `pg_toast`, `pg_temp_N`,
 * `pg_toast_temp_N`), so every name that starts with it is left out too. The one place of this
 * rule: `readSnapshotIn` and the queries read it, and so does the config's refusal of these names
 * (`schemaNameProblem`), so the two never differ (held by the spec of `listed-schemas.ts`).
 */
export const OWN_SCHEMAS: { names: readonly string[]; prefix: string } = {
  names: ['information_schema', BFLOO_NAMESPACE],
  prefix: 'pg_'
};

/**
 * The kinds of a reference, each with its value and its words, in the order a report says them
 * (as of 2026-11-28): under a column, a foreign key, its column type, default, generated
 * expression and collation; under a table, a check, an index, a partition, an `INHERITS` parent
 * and a table type; and `depends_on` for every other dependency PostgreSQL records, so none is
 * dropped. A `named` kind's words end with the name of the constraint or index. The manual's two
 * tables of them (`how-it-works.md`'s words, `json.md`'s `kind` values) are held equal to this one
 * (`report/references-docs.unit.spec.ts`).
 */
export const REFERENCE_KINDS: readonly ReferenceKindRow[] = [
  { kind: 'foreign_key', words: 'foreign key', named: true },
  { kind: 'column_type', words: 'column type', named: false },
  { kind: 'default', words: 'default', named: false },
  { kind: 'generated_expression', words: 'generated expression', named: false },
  { kind: 'collation', words: 'collation', named: false },
  { kind: 'check', words: 'check', named: true },
  { kind: 'index', words: 'index', named: true },
  { kind: 'partition', words: 'partition', named: false },
  { kind: 'inherits', words: 'inherits', named: false },
  { kind: 'table_type', words: 'table type', named: false },
  { kind: 'depends_on', words: 'depends on it', named: false }
];

/**
 * The migration tools' bookkeeping tables, which no comparison covers: what a tool records of
 * its own runs is not the team's schema. Matched exactly, never by pattern, so a team's own
 * `migrations` or `schema_migrations_backup` stays. A name is matched in any namespace, as the
 * tools put theirs in the schema a team chooses (Prisma's `?schema=`, Drizzle's
 * `migrationsSchema`); they are names no team would give its own table. By tool: Prisma
 * (`_prisma_migrations`); Drizzle (`__drizzle_migrations`); Rails (`ar_internal_metadata`);
 * Rails, golang-migrate, dbmate and Ecto, which share one name, so the entry's `tool` names all
 * four (`schema_migrations`, as of 2026-11-14); Django (`django_migrations`); Flyway
 * (`flyway_schema_history`); Liquibase (`databasechangelog`, `databasechangeloglock`); Knex
 * (`knex_migrations`, `knex_migrations_lock`); Kysely (`kysely_migration`,
 * `kysely_migration_lock`); goose (`goose_db_version`); Alembic (`alembic_version`); Sequelize
 * (`SequelizeMeta`).
 */
export const BOOKKEEPING_TABLES: readonly BookkeepingTable[] = [
  { tool: 'Prisma', name: '_prisma_migrations' },
  { tool: 'Drizzle', name: '__drizzle_migrations' },
  { tool: 'Rails, golang-migrate, dbmate and Ecto', name: 'schema_migrations' },
  { tool: 'Rails', name: 'ar_internal_metadata' },
  { tool: 'Django', name: 'django_migrations' },
  { tool: 'Flyway', name: 'flyway_schema_history' },
  { tool: 'Liquibase', name: 'databasechangelog' },
  { tool: 'Liquibase', name: 'databasechangeloglock' },
  { tool: 'Knex', name: 'knex_migrations' },
  { tool: 'Knex', name: 'knex_migrations_lock' },
  { tool: 'Kysely', name: 'kysely_migration' },
  { tool: 'Kysely', name: 'kysely_migration_lock' },
  { tool: 'goose', name: 'goose_db_version' },
  { tool: 'Alembic', name: 'alembic_version' },
  { tool: 'Sequelize', name: 'SequelizeMeta' }
];
