// `SNAPSHOT_CHECKED` and `SNAPSHOT_NOT_CHECKED`: the two lists of what a snapshot reads and does not
// read, each item with the word a person reads and a stable machine name, the lists apart

import { describe, expect, test } from 'bun:test';

import { CLONES, COLUMNS, CONSTRAINTS, ENUMS, INDEXES, TABLES } from './catalog.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from './constants.ts';

// The machine names and the words of both lists
const BOTH = [...SNAPSHOT_CHECKED, ...SNAPSHOT_NOT_CHECKED];

// Every query the snapshot reads with, as one text
const QUERIES = [TABLES, COLUMNS, CONSTRAINTS, INDEXES, CLONES, ENUMS].join('\n');

// The catalogs of what the snapshot does not read, by the kind of thing they hold: a query that
// named one would read that kind
const CATALOGS_NOT_READ: Record<string, readonly string[]> = {
  views: ['pg_views', 'pg_rewrite', 'pg_matviews'],
  functions: ['pg_proc'],
  triggers: ['pg_trigger'],
  sequences: ['pg_sequence', 'pg_sequences'],
  domains: ['typdefaultbin', 'typnotnull'],
  composite_types: ["typtype = 'c'"],
  range_types: ['pg_range', "typtype = 'r'"],
  policies: ['pg_policy', 'pg_policies'],
  roles: ['pg_roles', 'pg_authid', 'pg_auth_members'],
  grants: ['pg_default_acl', 'aclexplode', 'relacl'],
  rows: ['pg_stat_user_tables', 'n_live_tup', 'reltuples']
};

// Each catalog of that list as a row of its own, with the kind of thing it holds
const CATALOGS = Object.entries(CATALOGS_NOT_READ).flatMap(([kind, catalogs]) =>
  catalogs.map((catalog) => ({ kind, catalog }))
);

describe('what a snapshot reads and does not read', () => {
  test('names the five kinds of things the snapshot reads, with their machine names', () => {
    expect(SNAPSHOT_CHECKED).toEqual([
      { word: 'tables', name: 'tables' },
      { word: 'columns', name: 'columns' },
      { word: 'constraints', name: 'constraints' },
      { word: 'indexes', name: 'indexes' },
      { word: 'enum types', name: 'enum_types' }
    ]);
  });

  test('names the eleven kinds of things it does not read, with their machine names', () => {
    expect(SNAPSHOT_NOT_CHECKED.map((item) => item.name)).toEqual([
      'views',
      'functions',
      'triggers',
      'sequences',
      'domains',
      'composite_types',
      'range_types',
      'policies',
      'roles',
      'grants',
      'rows'
    ]);
  });

  test('has a catalog check for each kind of thing it does not read', () => {
    expect(Object.keys(CATALOGS_NOT_READ)).toEqual(SNAPSHOT_NOT_CHECKED.map((item) => item.name));
  });

  test.each(CATALOGS)('no query names $catalog', ({ catalog }) => {
    expect(QUERIES).not.toContain(catalog);
  });

  test('reads only plain and partitioned tables, never a view or a sequence, which have other kinds', () => {
    expect(TABLES).toContain("c.relkind IN ('r', 'p')");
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
});
