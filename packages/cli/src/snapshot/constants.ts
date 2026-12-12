// The settings of a snapshot: what its read covers and what it does not, the session settings it
// pins so definitions print the same everywhere, the namespace bfloo keeps its own tables in, the
// schemas no one lists, and the migration tools' bookkeeping tables that every comparison leaves
// out (as of 2026-11-23)

import type {
  BookkeepingTable,
  IdentityCatalog,
  IdHolder,
  PrintedCatalog,
  PrintSetting,
  ReferenceKindRow,
  SnapshotScopeItem
} from './types.ts';

/**
 * What a snapshot reads, in the order a report says it. Each item is a query of `read.ts`
 * (`TABLES`, `COLUMNS`, `CONSTRAINTS`, `INDEXES` and `ENUMS`, in `catalog.ts`); the review and gate
 * records name these, the reports say them, and the comment says each with what it covers. The
 * manual's table of them (`how-it-works.md`) holds the same list (held by
 * `report/scope-docs.unit.spec.ts`). A name here is read whole: a part of a kind that is read
 * does not move the kind from `SNAPSHOT_NOT_CHECKED` (as of 2026-12-04).
 */
export const SNAPSHOT_CHECKED: readonly SnapshotScopeItem[] = [
  { word: 'tables', name: 'tables', covers: 'plain and partitioned tables, and their partitions' },
  {
    word: 'columns',
    name: 'columns',
    covers: 'the type, default, NOT NULL, identity, generation and collation of each'
  },
  {
    word: 'constraints',
    name: 'constraints',
    covers: 'primary key, unique, foreign key, check and exclusion constraints'
  },
  {
    word: 'indexes',
    name: 'indexes',
    covers: 'the indexes of tables, not those of materialized views'
  },
  { word: 'enum types', name: 'enum_types', covers: 'the labels and their order' }
];

/**
 * What a snapshot does not read, in the order a report says it, by theme: what lives in a schema,
 * then the options of what is read, then who may do what, then what lies outside the database, then
 * rows. One item for each group of kinds, with what it covers; a kind of object that is under no
 * word of `SNAPSHOT_CHECKED` is not checked, named here or not (the manual says so, and
 * `snapshot/catalogs.integration.spec.ts` holds every catalog of PostgreSQL to one of the two
 * lists). A migration that changes only these produces no finding, so a pass says nothing of them.
 * A function, a sequence or a domain is read only as the name of what a reference points at.
 * Shaped as `SNAPSHOT_CHECKED`, for what is not covered (as of 2026-12-04).
 */
export const SNAPSHOT_NOT_CHECKED: readonly SnapshotScopeItem[] = [
  {
    word: 'views',
    name: 'views',
    covers: 'views and materialized views, and the indexes of a materialized view'
  },
  { word: 'functions', name: 'functions', covers: 'functions, procedures and aggregates' },
  { word: 'triggers', name: 'triggers', covers: 'triggers and event triggers' },
  { word: 'rules', name: 'rules', covers: 'rewrite rules (CREATE RULE)' },
  {
    word: 'sequences',
    name: 'sequences',
    covers:
      "a sequence's definition, also of the one behind an identity column, and its current value"
  },
  {
    word: 'domains',
    name: 'domains',
    covers: "a domain's base type, default, NOT NULL and checks"
  },
  {
    word: 'composite types',
    name: 'composite_types',
    covers: 'the attributes of a composite type'
  },
  { word: 'range types', name: 'range_types', covers: 'range types and multirange types' },
  {
    word: 'base types',
    name: 'base_types',
    covers: 'types made in C with CREATE TYPE, and shell types'
  },
  {
    word: 'casts and operators',
    name: 'casts_and_operators',
    covers: 'casts, operators, operator classes and operator families'
  },
  {
    word: 'collations and conversions',
    name: 'collations_and_conversions',
    covers: 'collations themselves, and encoding conversions'
  },
  {
    word: 'text search',
    name: 'text_search',
    covers: 'configurations, dictionaries, parsers and templates'
  },
  {
    word: 'languages and access methods',
    name: 'languages_and_access_methods',
    covers: 'procedural languages, transforms, and access methods themselves'
  },
  {
    word: 'statistics objects',
    name: 'statistics_objects',
    covers: 'extended statistics (CREATE STATISTICS)'
  },
  {
    word: 'foreign data',
    name: 'foreign_data',
    covers: 'foreign-data wrappers, foreign servers, user mappings and foreign tables'
  },
  {
    word: 'publications and subscriptions',
    name: 'publications_and_subscriptions',
    covers: 'what logical replication publishes and subscribes to'
  },
  {
    word: 'extensions',
    name: 'extensions',
    covers: 'the extension itself, its version and its schema'
  },
  {
    word: 'schemas',
    name: 'schemas',
    covers: 'a schema itself: that it is made, renamed or dropped, its owner and its privileges'
  },
  {
    word: 'table options',
    name: 'table_options',
    covers:
      "a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index"
  },
  {
    word: 'column options',
    name: 'column_options',
    covers:
      "storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint"
  },
  { word: 'inheritance', name: 'inheritance', covers: 'INHERITS parents and typed tables' },
  {
    word: 'comments and security labels',
    name: 'comments_and_security_labels',
    covers: 'COMMENT ON and SECURITY LABEL'
  },
  {
    word: 'row security',
    name: 'row_security',
    covers: "a table's two row-level security flags (enabled and forced) and its policies"
  },
  { word: 'owners', name: 'owners', covers: 'who owns a table, a type or another object' },
  {
    word: 'grants',
    name: 'grants',
    covers: 'privileges given by GRANT and taken by REVOKE'
  },
  {
    word: 'default privileges',
    name: 'default_privileges',
    covers: 'ALTER DEFAULT PRIVILEGES'
  },
  { word: 'roles', name: 'roles', covers: 'roles and their memberships' },
  {
    word: 'cluster objects',
    name: 'cluster_objects',
    covers:
      'tablespaces, databases, the settings of the server, a role or a database, replication origins'
  },
  {
    word: 'rows',
    name: 'rows',
    covers: 'the data in tables, large objects and planner statistics'
  }
];

/**
 * The `search_path` a snapshot is read under, as the value of `SET LOCAL search_path`: `pg_catalog`
 * then `pg_temp`, last. `format_type` and `pg_get_expr` qualify a name by the session's path, so
 * the role's or the server's would change what is read; and PostgreSQL searches the session's
 * temporary schema first unless the path names it, so a temporary table called `pg_class` would
 * stand in for the catalog. `readSnapshotIn` sets it for the transaction, and no read changes it.
 */
export const PINNED_SEARCH_PATH = 'pg_catalog, pg_temp';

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

/**
 * The session setting the snapshot read pins for how its statements run, where `PRINT_SETTINGS`
 * pin what they print: JIT compilation off (as of 2026-12-11). The planner overestimates the rows
 * of the recursive part of `IDENTITIES`, so its cost passes `jit_above_cost`, and PostgreSQL then
 * compiles the statement with LLVM before it runs it, which takes far longer than the run itself;
 * no statement of the read repays a compile. A server built without LLVM takes the setting too.
 */
export const RUN_SETTING = { name: 'jit', value: 'off' } as const;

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

/**
 * What the byte order is read from (as of 2026-12-10): the constant `'********'::text` in the
 * stored rule of the system view `pg_catalog.pg_roles`, which the server wrote itself, held by
 * `consttype` `type` (25, `text`). Its datum is a `text` of `length` bytes: a header of 4 bytes
 * and the eight characters. A 4-byte header holds the datum's size shifted left by two on a
 * little-endian server (`12 << 2`, bytes `48 0 0 0`) and the size as it is on a big-endian one
 * (bytes `0 0 0 12`); `readByteOrder` tells them apart by the header's bytes. Measured on
 * PostgreSQL 15, 16, 17 and 18 (2026-12-10): the rule holds this one text constant of 12 bytes, and
 * its header is `48 0 0 0` on each, a little-endian server's. No big-endian server was at hand.
 */
export const BYTE_ORDER_PROBE = {
  type: 25,
  length: 12,
  little: [48, 0, 0, 0],
  big: [0, 0, 0, 12]
} as const;

/**
 * The catalog each registered-object type's id names: a constant of one of these holds the `oid`
 * of an object of that catalog in its four bytes (as of 2026-12-10). The ids of the types are
 * `pg_type.dat`'s own, the same in every database (`trees.integration.spec.ts` reads each from a
 * server and holds it to the type's name): `regproc` 24, `regprocedure` 2202, `regoper` 2203,
 * `regoperator` 2204, `regclass` 2205, `regtype` 2206, `regconfig` 3734, `regdictionary` 3769,
 * `regnamespace` 4089, `regrole` 4096 and `regcollation` 4191. A collector knows them before it
 * has read a type, so it finds the id inside such a constant in the first read.
 */
export const REGISTERED_TYPES: ReadonlyMap<number, IdentityCatalog> = new Map([
  [24, 'function'],
  [2202, 'function'],
  [2203, 'operator'],
  [2204, 'operator'],
  [2205, 'relation'],
  [2206, 'type'],
  [3734, 'text-search-configuration'],
  [3769, 'text-search-dictionary'],
  [4089, 'schema'],
  [4096, 'role'],
  [4191, 'collation']
]);

/**
 * The type a constant of the anonymous composite type has (`record`, `pg_type.dat`'s 2249): its
 * attributes are named by no catalog, so what it holds means nothing across databases.
 */
export const ANONYMOUS_RECORD_TYPE = 2249;

/**
 * The access control list entry type (`aclitem`, `pg_type.dat`'s 1033): it holds the ids of
 * roles inside bytes whose layout a reader of constants does not decode, so a constant of it is
 * refused (as of 2026-12-10).
 */
export const ACL_ITEM_TYPE = 1033;

/** What a refused constant of the type `aclitem` is told with: it holds ids no name replaces. */
export const ACL_ITEM_HOLDER: IdHolder = {
  name: 'aclitem',
  holds: 'the ids of roles',
  byName: false
};

/**
 * The types that hold ids, by the type's id (`pg_type.dat`'s own, held to the server's names by
 * `trees.integration.spec.ts`; as of 2026-12-10): a constant of one of these, or of an array, a
 * domain or a range of one, is refused, since the same number means another object, transaction
 * or column in another database and no catalog names it. Each says what its numbers are and
 * whether a name can be written for what they stand for (`IdHolder`).
 *
 * Every other type of `pg_catalog` was looked through: the registered objects (`reg…`) are named
 * by `REGISTERED_TYPES`, `aclitem` (`ACL_ITEM_HOLDER`) and the anonymous `record` are refused on
 * their own, and the rest hold values that are the same wherever they were written, `tid` (a
 * position the person typed) and `pg_lsn` (a log position the person typed) among them, which
 * stay read as their bytes.
 */
export const ID_HOLDING_TYPES: ReadonlyMap<number, IdHolder> = new Map([
  [22, { name: 'int2vector', holds: 'column numbers', byName: false }],
  [26, { name: 'oid', holds: 'object ids', byName: true }],
  [28, { name: 'xid', holds: 'transaction ids', byName: false }],
  [29, { name: 'cid', holds: 'command ids', byName: false }],
  [30, { name: 'oidvector', holds: 'object ids', byName: true }],
  [194, { name: 'pg_node_tree', holds: 'the ids of objects inside a tree', byName: false }],
  [2970, { name: 'txid_snapshot', holds: 'transaction ids', byName: false }],
  [3361, { name: 'pg_ndistinct', holds: 'column numbers', byName: false }],
  [3402, { name: 'pg_dependencies', holds: 'column numbers', byName: false }],
  [5017, { name: 'pg_mcv_list', holds: 'column numbers and the ids of types', byName: false }],
  [5038, { name: 'pg_snapshot', holds: 'transaction ids', byName: false }],
  [5069, { name: 'xid8', holds: 'transaction ids', byName: false }]
]);

/**
 * The catalogs of `IdentityCatalog` in the order `IDENTITIES` takes them as its parameters, `$1`
 * to `$12` (as of 2026-12-10).
 */
export const IDENTITY_CATALOGS: readonly IdentityCatalog[] = [
  'type',
  'function',
  'operator',
  'operator-class',
  'operator-family',
  'collation',
  'relation',
  'schema',
  'role',
  'enum-label',
  'text-search-configuration',
  'text-search-dictionary'
];

/**
 * The catalogs of `PrintedCatalog` in the order `PRINTED_REFERENCES` takes them as its parameters,
 * `$1` to `$4`, and the order the printed references of an index or a constraint are listed in (as
 * of 2026-12-12).
 */
export const PRINTED_CATALOGS: readonly PrintedCatalog[] = [
  'function',
  'operator',
  'type',
  'collation'
];

/**
 * The most statements that read the identities of one snapshot (3, as of 2026-12-10). The first is
 * always sent, even when the trees hold no id: it names every id the trees and the rows hold,
 * every type they reach and every enum label of those. A constant that holds an array or a
 * composite of registered objects holds ids that only its types' facts reveal, and a second
 * statement names them; a third is for the ids the second's own names reveal, which no constant
 * seen so far needs. An id still unnamed after the third is left with a problem (`not read: …`),
 * which a comparison reports, never a guess.
 */
export const MAX_IDENTITY_READS = 3;
