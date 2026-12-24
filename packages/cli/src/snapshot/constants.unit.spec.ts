// `SNAPSHOT_CHECKED` and `SNAPSHOT_NOT_CHECKED`: the two lists of what a snapshot reads and does not
// read, each item with the word a person reads, a stable machine name and what it covers, the lists
// apart; and the queries held to the lists, so a name of `SNAPSHOT_NOT_CHECKED` is never read by one

import { describe, expect, test } from 'bun:test';

import {
  CLONED_CONSTRAINTS,
  CLONED_INDEXES,
  COLUMNS,
  CONSTRAINTS,
  ENUMS,
  INDEXES,
  REFERENCES,
  SCHEMAS,
  TABLES
} from './catalog.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from './constants.ts';

// The machine names and the words of both lists
const BOTH = [...SNAPSHOT_CHECKED, ...SNAPSHOT_NOT_CHECKED];

// Every query the snapshot reads with, as one text
const QUERIES = [
  SCHEMAS,
  TABLES,
  COLUMNS,
  CONSTRAINTS,
  INDEXES,
  CLONED_CONSTRAINTS,
  CLONED_INDEXES,
  ENUMS,
  REFERENCES
].join('\n');

// The catalogs and columns of what the snapshot does not read, by the kind of thing they hold: a
// query that named one would read that kind. A marker is a name no query uses for what it does
// read, so `reloptions` (an index's storage options, read by `INDEXES` and, for the index behind a
// key, `CONSTRAINTS`), `pg_am` (an index's method), `pg_collation` (a column's collation),
// `pg_inherits` and `pg_extension` (partitions, and leaving out what an extension made),
// `reloftype` (a reference onto a table's type) and `pg_proc` (a reference onto a function) are
// never markers: a table's options are marked by `relpersistence` and its kin instead (as of
// 2026-12-04). `attoptions` is no marker either: `INDEXES` and `CONSTRAINTS` read it of an index's
// own columns, where PostgreSQL keeps the options of an operator class (`siglen=64`), while a
// table's per-column settings stay unread (as of 2026-12-10). `SCHEMAS` and `REFERENCES` are in the
// queries too, as they name catalogs of their own
const CATALOGS_NOT_READ: Record<string, readonly string[]> = {
  views: ['pg_views', 'pg_rewrite', 'pg_matviews'],
  functions: ['prokind', 'prosrc'],
  triggers: ['pg_trigger', 'pg_event_trigger'],
  rules: ['pg_rewrite', 'ev_class'],
  sequences: ['pg_sequence', 'pg_sequences'],
  domains: ['typdefaultbin', 'typnotnull'],
  composite_types: ["typtype = 'c'"],
  range_types: ['pg_range', "typtype = 'r'"],
  base_types: ["typtype = 'b'", 'typinput'],
  casts_and_operators: ['pg_cast', 'pg_amop', 'pg_amproc'],
  collations_and_conversions: ['pg_conversion', 'collprovider'],
  text_search: ['pg_ts_config', 'pg_ts_dict', 'pg_ts_parser', 'pg_ts_template'],
  languages_and_access_methods: ['pg_language', 'pg_transform', 'amhandler'],
  statistics_objects: ['pg_statistic_ext'],
  foreign_data: [
    'pg_foreign_data_wrapper',
    'pg_foreign_server',
    'pg_foreign_table',
    'pg_user_mapping'
  ],
  publications_and_subscriptions: ['pg_publication', 'pg_subscription'],
  extensions: ['extversion', 'extnamespace', 'pg_available_extensions'],
  schemas: ['nspowner', 'nspacl'],
  table_options: ['relpersistence', 'relreplident', 'reltablespace', 'indisclustered'],
  column_options: ['attstorage', 'attcompression', 'attstattarget'],
  inheritance: ['inhseqno', 'relhassubclass'],
  comments_and_security_labels: ['pg_description', 'pg_seclabel', 'obj_description'],
  row_security: ['pg_policy', 'pg_policies', 'relrowsecurity', 'relforcerowsecurity'],
  owners: ['relowner', 'typowner'],
  grants: ['aclexplode', 'relacl', 'attacl', 'typacl'],
  default_privileges: ['pg_default_acl', 'defaclacl'],
  roles: ['pg_roles', 'pg_authid', 'pg_auth_members'],
  cluster_objects: ['pg_tablespace', 'pg_database', 'pg_db_role_setting', 'pg_replication_origin'],
  rows: ['pg_stat_user_tables', 'n_live_tup', 'reltuples', 'pg_statistic', 'pg_largeobject']
};

// Each catalog of that list as a row of its own, with the kind of thing it holds
const CATALOGS = Object.entries(CATALOGS_NOT_READ).flatMap(([kind, catalogs]) =>
  catalogs.map((catalog) => ({ kind, catalog }))
);

describe('what a snapshot reads and does not read', () => {
  test('names the five kinds of things the snapshot reads, with their machine names and covers', () => {
    expect(SNAPSHOT_CHECKED).toEqual([
      {
        word: 'tables',
        name: 'tables',
        covers: 'plain and partitioned tables, and their partitions'
      },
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
    ]);
  });

  test('names the 29 kinds of things it does not read, with their machine names, in order', () => {
    expect(SNAPSHOT_NOT_CHECKED.map((item) => item.name)).toEqual([
      'views',
      'functions',
      'triggers',
      'rules',
      'sequences',
      'domains',
      'composite_types',
      'range_types',
      'base_types',
      'casts_and_operators',
      'collations_and_conversions',
      'text_search',
      'languages_and_access_methods',
      'statistics_objects',
      'foreign_data',
      'publications_and_subscriptions',
      'extensions',
      'schemas',
      'table_options',
      'column_options',
      'inheritance',
      'comments_and_security_labels',
      'row_security',
      'owners',
      'grants',
      'default_privileges',
      'roles',
      'cluster_objects',
      'rows'
    ]);
  });

  test('says what each kind of thing it does not read covers', () => {
    expect(SNAPSHOT_NOT_CHECKED.map((item) => `${item.word}: ${item.covers}`)).toEqual([
      'views: views and materialized views, and the indexes of a materialized view',
      'functions: functions, procedures and aggregates',
      'triggers: triggers and event triggers',
      'rules: rewrite rules (CREATE RULE)',
      "sequences: a sequence's definition, also of the one behind an identity column, and its current value",
      "domains: a domain's base type, default, NOT NULL and checks",
      'composite types: the attributes of a composite type',
      'range types: range types and multirange types',
      'base types: types made in C with CREATE TYPE, and shell types',
      'casts and operators: casts, operators, operator classes and operator families',
      'collations and conversions: collations themselves, and encoding conversions',
      'text search: configurations, dictionaries, parsers and templates',
      'languages and access methods: procedural languages, transforms, and access methods themselves',
      'statistics objects: extended statistics (CREATE STATISTICS)',
      'foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables',
      'publications and subscriptions: what logical replication publishes and subscribes to',
      'extensions: the extension itself, its version and its schema',
      'schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges',
      "table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index",
      "column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint",
      'inheritance: INHERITS parents and typed tables',
      'comments and security labels: COMMENT ON and SECURITY LABEL',
      "row security: a table's two row-level security flags (enabled and forced) and its policies",
      'owners: who owns a table, a type or another object',
      'grants: privileges given by GRANT and taken by REVOKE',
      'default privileges: ALTER DEFAULT PRIVILEGES',
      'roles: roles and their memberships',
      'cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins',
      'rows: the data in tables, large objects and planner statistics'
    ]);
  });

  test('has a catalog check for each kind of thing it does not read', () => {
    expect(Object.keys(CATALOGS_NOT_READ)).toEqual(SNAPSHOT_NOT_CHECKED.map((item) => item.name));
  });

  test.each(CATALOGS)('no query names $catalog, which marks $kind', ({ catalog }) => {
    expect(QUERIES).not.toContain(catalog);
  });

  test('reads only plain and partitioned tables, never a view or a sequence, which have other kinds', () => {
    expect(TABLES).toContain(
      `c.relkind OPERATOR(pg_catalog.=) ANY (ARRAY['r', 'p']::pg_catalog."char"[])`
    );
  });

  test('holds no name or word twice, and no kind in both lists', () => {
    expect(new Set(BOTH.map((item) => item.name)).size).toBe(BOTH.length);
    expect(new Set(BOTH.map((item) => item.word)).size).toBe(BOTH.length);
  });

  test.each(BOTH)(
    'writes the name of $word in snake_case, the words apart by an underscore',
    ({ word, name }) => {
      expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(name).toBe(word.replaceAll(' ', '_'));
    }
  );

  test.each(BOTH)('says what $word covers, in words, with no stop at the end', ({ covers }) => {
    expect(covers.trim()).not.toBe('');
    expect(covers).toBe(covers.trim());
    expect(covers).not.toEndWith('.');
  });
});
