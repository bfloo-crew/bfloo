// The settings of a snapshot: the namespace bfloo keeps its own tables in, and the migration tools'
// bookkeeping tables that every comparison leaves out (as of 2026-11-12)

import type { BookkeepingTable } from './types.ts';

/** The namespace of bfloo's own tables (managed mode, later); every table in it is left out. */
export const BFLOO_NAMESPACE = 'bfloo';

/**
 * The migration tools' bookkeeping tables, which no comparison covers: what a tool records of
 * its own runs is not the team's schema. Matched exactly, never by pattern, so a team's own
 * `migrations` or `schema_migrations_backup` stays. A name is matched in any namespace, as the
 * tools put theirs in the schema a team chooses (Prisma's `?schema=`, Drizzle's
 * `migrationsSchema`); they are names no team would give its own table. By tool: Prisma
 * (`_prisma_migrations`); Drizzle (`__drizzle_migrations`); Rails (`schema_migrations`,
 * `ar_internal_metadata`; the first is also golang-migrate's, dbmate's and Ecto's); Django
 * (`django_migrations`); Flyway
 * (`flyway_schema_history`); Liquibase (`databasechangelog`, `databasechangeloglock`); Knex
 * (`knex_migrations`, `knex_migrations_lock`); Kysely (`kysely_migration`,
 * `kysely_migration_lock`); goose (`goose_db_version`); Alembic (`alembic_version`); Sequelize
 * (`SequelizeMeta`).
 */
export const BOOKKEEPING_TABLES: readonly BookkeepingTable[] = [
  { tool: 'Prisma', name: '_prisma_migrations' },
  { tool: 'Drizzle', name: '__drizzle_migrations' },
  { tool: 'Rails', name: 'schema_migrations' },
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
