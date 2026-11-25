// The settings of a snapshot: what its read covers and what it does not, the session settings it
// pins so definitions print the same everywhere, the namespace bfloo keeps its own tables in, and
// the migration tools' bookkeeping tables that every comparison leaves out (as of 2026-11-23)

import type { BookkeepingTable, PrintSetting, SnapshotScopeItem } from './types.ts';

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
 * What a snapshot does not read (as of 2026-11-23), in the order a report says it: no query of
 * the snapshot touches a view, a function, a trigger, a sequence, a row-security policy, a role,
 * a grant or a row. A migration that changes only these produces no finding, so a pass says
 * nothing of them. Shaped as `SNAPSHOT_CHECKED`, for what is not covered.
 */
export const SNAPSHOT_NOT_CHECKED: readonly SnapshotScopeItem[] = [
  { word: 'views', name: 'views' },
  { word: 'functions', name: 'functions' },
  { word: 'triggers', name: 'triggers' },
  { word: 'sequences', name: 'sequences' },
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
