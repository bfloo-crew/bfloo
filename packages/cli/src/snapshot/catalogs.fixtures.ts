// Test only: the committed list of PostgreSQL's catalogs and of the letters that tell kinds apart,
// each placed in the items of `SNAPSHOT_CHECKED` or `SNAPSHOT_NOT_CHECKED` it belongs to, which
// `catalogs.integration.spec.ts` holds to every PostgreSQL major the tests run on

import type { PostgresMajor } from '@bfloo/test-harness';

/**
 * Something placed in at least one item of the scope. An item is a plain string, so a name that is
 * in neither list fails the spec that holds the table, with no cast.
 */
export interface PlacedInItems {
  /**
   * The machine names (`name`) of the items of the two scope lists it holds something of, every one
   * when it holds several kinds of object (`pg_class` holds tables, indexes, views, sequences and
   * more).
   */
  items: readonly [string, ...string[]];
}

/** Something placed in no item of the scope, which says why: a support of other catalogs. */
export interface PlacedInNone {
  /** Always empty: it holds nothing of an item. */
  items: readonly [];
  /** Why it belongs to no item. */
  reason: string;
}

/** Where something belongs in the scope: in items, or in none with the reason. */
export type ScopePlace = PlacedInItems | PlacedInNone;

/**
 * One catalog of the `pg_catalog` schema: a table (`relkind` `r`) there, with the scope it belongs
 * to and `since`, the first major that has it, left out when it is 15 (the oldest the tests run).
 */
export type CatalogPlace = ScopePlace & {
  /** The catalog's name. */
  name: string;
  /** The first major that has the catalog, left out when it is 15 or earlier. */
  since?: PostgresMajor;
};

/** One letter a column of a catalog uses to tell kinds apart, placed in the scope. */
export type LetterPlace = ScopePlace & {
  /** The catalog column that holds the letter: `relkind`, `typtype` or `prokind`. */
  column: 'relkind' | 'typtype' | 'prokind';
  /** The letter itself, as PostgreSQL's documentation lists it. */
  letter: string;
  /** The kind it stands for, in the documentation's words. */
  kind: string;
};

/**
 * Every catalog PostgreSQL 15, 16, 17 and 18 have (as of 2026-12-04, asked of the four pinned
 * images: the same 64 on each, so no row has a `since`), the same 64 as Table 52.1 of the
 * documentation's "System Catalogs: Overview". A catalog that holds several kinds of object names
 * every item (`pg_class`, `pg_type`, `pg_proc`, `pg_attribute`, `pg_namespace`). A catalog that is
 * only a support of another names the item of the object it supports. The spec holds that every
 * catalog is placed, that each item named is real and that each item has a catalog, but not that a
 * catalog is in the right item, which review does.
 */
export const CATALOGS: readonly CatalogPlace[] = [
  { name: 'pg_aggregate', items: ['functions'] },
  { name: 'pg_am', items: ['languages_and_access_methods'] },
  { name: 'pg_amop', items: ['casts_and_operators'] },
  { name: 'pg_amproc', items: ['casts_and_operators'] },
  { name: 'pg_attrdef', items: ['columns'] },
  { name: 'pg_attribute', items: ['columns', 'column_options', 'composite_types', 'grants'] },
  { name: 'pg_auth_members', items: ['roles'] },
  { name: 'pg_authid', items: ['roles'] },
  { name: 'pg_cast', items: ['casts_and_operators'] },
  {
    name: 'pg_class',
    items: [
      'tables',
      'indexes',
      'views',
      'sequences',
      'composite_types',
      'foreign_data',
      'table_options',
      'inheritance',
      'row_security',
      'owners',
      'grants'
    ]
  },
  { name: 'pg_collation', items: ['collations_and_conversions'] },
  { name: 'pg_constraint', items: ['constraints', 'domains', 'columns', 'column_options'] },
  { name: 'pg_conversion', items: ['collations_and_conversions'] },
  { name: 'pg_database', items: ['cluster_objects'] },
  { name: 'pg_db_role_setting', items: ['cluster_objects'] },
  { name: 'pg_default_acl', items: ['default_privileges'] },
  {
    name: 'pg_depend',
    items: [],
    reason: 'support: which object depends on which, for every kind at once'
  },
  { name: 'pg_description', items: ['comments_and_security_labels'] },
  { name: 'pg_enum', items: ['enum_types'] },
  { name: 'pg_event_trigger', items: ['triggers'] },
  { name: 'pg_extension', items: ['extensions'] },
  { name: 'pg_foreign_data_wrapper', items: ['foreign_data'] },
  { name: 'pg_foreign_server', items: ['foreign_data'] },
  { name: 'pg_foreign_table', items: ['foreign_data'] },
  { name: 'pg_index', items: ['indexes', 'table_options'] },
  { name: 'pg_inherits', items: ['tables', 'inheritance'] },
  { name: 'pg_init_privs', items: ['grants'] },
  { name: 'pg_language', items: ['languages_and_access_methods'] },
  { name: 'pg_largeobject', items: ['rows'] },
  { name: 'pg_largeobject_metadata', items: ['rows', 'owners', 'grants'] },
  { name: 'pg_namespace', items: ['schemas', 'owners', 'grants'] },
  { name: 'pg_opclass', items: ['casts_and_operators'] },
  { name: 'pg_operator', items: ['casts_and_operators'] },
  { name: 'pg_opfamily', items: ['casts_and_operators'] },
  { name: 'pg_parameter_acl', items: ['grants'] },
  { name: 'pg_partitioned_table', items: ['tables'] },
  { name: 'pg_policy', items: ['row_security'] },
  { name: 'pg_proc', items: ['functions', 'owners', 'grants'] },
  { name: 'pg_publication', items: ['publications_and_subscriptions'] },
  { name: 'pg_publication_namespace', items: ['publications_and_subscriptions'] },
  { name: 'pg_publication_rel', items: ['publications_and_subscriptions'] },
  { name: 'pg_range', items: ['range_types'] },
  { name: 'pg_replication_origin', items: ['cluster_objects'] },
  { name: 'pg_rewrite', items: ['rules', 'views'] },
  { name: 'pg_seclabel', items: ['comments_and_security_labels'] },
  { name: 'pg_sequence', items: ['sequences'] },
  {
    name: 'pg_shdepend',
    items: [],
    reason: 'support: which shared object (a role, a tablespace) a database object depends on'
  },
  { name: 'pg_shdescription', items: ['comments_and_security_labels'] },
  { name: 'pg_shseclabel', items: ['comments_and_security_labels'] },
  { name: 'pg_statistic', items: ['rows'] },
  { name: 'pg_statistic_ext', items: ['statistics_objects'] },
  { name: 'pg_statistic_ext_data', items: ['statistics_objects'] },
  { name: 'pg_subscription', items: ['publications_and_subscriptions'] },
  { name: 'pg_subscription_rel', items: ['publications_and_subscriptions'] },
  { name: 'pg_tablespace', items: ['cluster_objects'] },
  { name: 'pg_transform', items: ['languages_and_access_methods'] },
  { name: 'pg_trigger', items: ['triggers'] },
  { name: 'pg_ts_config', items: ['text_search'] },
  { name: 'pg_ts_config_map', items: ['text_search'] },
  { name: 'pg_ts_dict', items: ['text_search'] },
  { name: 'pg_ts_parser', items: ['text_search'] },
  { name: 'pg_ts_template', items: ['text_search'] },
  {
    name: 'pg_type',
    items: [
      'enum_types',
      'domains',
      'composite_types',
      'range_types',
      'base_types',
      'owners',
      'grants'
    ]
  },
  { name: 'pg_user_mapping', items: ['foreign_data'] }
];

/**
 * The letters PostgreSQL's documentation lists for the three columns that tell kinds apart inside
 * one catalog (as of 2026-12-04, from the pages of `pg_class`, `pg_type` and `pg_proc`), each placed
 * as a catalog is. A new letter is caught by the spec only when the server's own catalogs or the
 * spec's small database use it.
 */
export const LETTERS: readonly LetterPlace[] = [
  { column: 'relkind', letter: 'r', kind: 'ordinary table', items: ['tables'] },
  { column: 'relkind', letter: 'i', kind: 'index', items: ['indexes'] },
  { column: 'relkind', letter: 'S', kind: 'sequence', items: ['sequences'] },
  {
    column: 'relkind',
    letter: 't',
    kind: 'TOAST table',
    items: [],
    reason: 'support: the side table PostgreSQL keeps for the large values of a table'
  },
  { column: 'relkind', letter: 'v', kind: 'view', items: ['views'] },
  { column: 'relkind', letter: 'm', kind: 'materialized view', items: ['views'] },
  { column: 'relkind', letter: 'c', kind: 'composite type', items: ['composite_types'] },
  { column: 'relkind', letter: 'f', kind: 'foreign table', items: ['foreign_data'] },
  { column: 'relkind', letter: 'p', kind: 'partitioned table', items: ['tables'] },
  { column: 'relkind', letter: 'I', kind: 'partitioned index', items: ['indexes'] },
  { column: 'typtype', letter: 'b', kind: 'base type', items: ['base_types'] },
  { column: 'typtype', letter: 'c', kind: 'composite type', items: ['composite_types'] },
  { column: 'typtype', letter: 'd', kind: 'domain', items: ['domains'] },
  { column: 'typtype', letter: 'e', kind: 'enum type', items: ['enum_types'] },
  { column: 'typtype', letter: 'm', kind: 'multirange type', items: ['range_types'] },
  {
    column: 'typtype',
    letter: 'p',
    kind: 'pseudo-type, or a shell type',
    items: ['base_types']
  },
  { column: 'typtype', letter: 'r', kind: 'range type', items: ['range_types'] },
  { column: 'prokind', letter: 'f', kind: 'normal function', items: ['functions'] },
  { column: 'prokind', letter: 'p', kind: 'procedure', items: ['functions'] },
  { column: 'prokind', letter: 'a', kind: 'aggregate function', items: ['functions'] },
  { column: 'prokind', letter: 'w', kind: 'window function', items: ['functions'] }
];

/**
 * The SQL of a small database that uses every letter of `LETTERS` a fresh server's own catalogs
 * lack (`S`, `m`, `c`, `f`, `p`, `I`, `e`, `d`, `r` among them) and the rest too, so the spec reads
 * them back from a server it made them on: a table with a large column (a TOAST table), a
 * partitioned table and its index, a sequence, a view, a materialized view, a composite type, a
 * foreign table, an enum, a domain, a range type (and the multirange PostgreSQL makes with it),
 * a procedure, an aggregate and a shell type (a type named and not yet defined).
 */
export const LETTERS_DATABASE = `
  CREATE TABLE plain (id int, body text);
  CREATE TABLE parted (id int) PARTITION BY RANGE (id);
  CREATE INDEX parted_id ON parted (id);
  CREATE SEQUENCE counter;
  CREATE VIEW plain_view AS SELECT id FROM plain;
  CREATE MATERIALIZED VIEW plain_materialized AS SELECT id FROM plain;
  CREATE TYPE pair AS (x int, y int);
  CREATE FOREIGN DATA WRAPPER wrapper;
  CREATE SERVER remote FOREIGN DATA WRAPPER wrapper;
  CREATE FOREIGN TABLE remote_table (id int) SERVER remote;
  CREATE TYPE mood AS ENUM ('sad', 'happy');
  CREATE DOMAIN positive AS int CHECK (VALUE > 0);
  CREATE TYPE span AS RANGE (subtype = int);
  CREATE PROCEDURE nothing() LANGUAGE sql AS 'SELECT 1';
  CREATE AGGREGATE first_of (int) (sfunc = int4larger, stype = int);
  CREATE TYPE unfinished;
`;
