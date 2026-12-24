// `checkedFold`: "What was checked" as a closed dropdown whose closed line counts the schemas
// compared and names the PostgreSQL, and whose parts each have a title with its count first and one
// name a line under it; the lists of schemas and tables not compared cut to their first names (as
// of 2026-11-30)

import { describe, expect, test } from 'bun:test';

import { recordOf, revision } from '../review/review.fixtures.ts';
import type { RecordReference, ReviewInput } from '../review/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { checkedFold } from './comment-checked.ts';
import { NO_PLACE } from './comment-place.ts';
import type { RunWords } from './comment-run.ts';

// The words "How it was run" is told: no branch, no repository, no database and no folder
const BARE: RunWords = { names: {}, notes: {}, place: NO_PLACE };

// A record on PostgreSQL 18.7 of the given parts, the commits `a…` and `b…`
function recordFor(parts: Partial<ReviewInput> = {}) {
  return recordOf({
    engineVersion: '18.7',
    head: revision('feat/x', `f${'0'.repeat(39)}`),
    base: revision('main', `e${'0'.repeat(39)}`),
    ...parts
  });
}

// The lines of the dropdown between its summary and its end
function inside(lines: string[]): string[] {
  return lines.slice(3, -3);
}

// A reference onto `auth.users.id`
function referenceOf(added: boolean): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
    kind: 'foreign_key',
    added
  };
}

// The lines of the last parts, which a record that says nothing more has: checked, not checked and
// how it was run
const CHECKED = [
  '#### Checked',
  '',
  '- tables: plain and partitioned tables, and their partitions',
  '- columns: the type, default, NOT NULL, identity, generation and collation of each',
  '- constraints: primary key, unique, foreign key, check and exclusion constraints',
  '- indexes: the indexes of tables, not those of materialized views',
  '- enum types: the labels and their order',
  '',
  '<a name="bfloo-not-checked"></a>',
  '',
  '#### Not checked',
  '',
  '- views: views and materialized views, and the indexes of a materialized view',
  '- functions: functions, procedures and aggregates',
  '- triggers: triggers and event triggers',
  '- rules: rewrite rules (CREATE RULE)',
  "- sequences: a sequence's definition, also of the one behind an identity column, and its current value",
  "- domains: a domain's base type, default, NOT NULL and checks",
  '- composite types: the attributes of a composite type',
  '- range types: range types and multirange types',
  '- base types: types made in C with CREATE TYPE, and shell types',
  '- casts and operators: casts, operators, operator classes and operator families',
  '- collations and conversions: collations themselves, and encoding conversions',
  '- text search: configurations, dictionaries, parsers and templates',
  '- languages and access methods: procedural languages, transforms, and access methods themselves',
  '- statistics objects: extended statistics (CREATE STATISTICS)',
  '- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables',
  '- publications and subscriptions: what logical replication publishes and subscribes to',
  '- extensions: the extension itself, its version and its schema',
  '- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges',
  "- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index",
  "- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint",
  '- inheritance: INHERITS parents and typed tables',
  '- comments and security labels: COMMENT ON and SECURITY LABEL',
  "- row security: a table's two row-level security flags (enabled and forced) and its policies",
  '- owners: who owns a table, a type or another object',
  '- grants: privileges given by GRANT and taken by REVOKE',
  '- default privileges: ALTER DEFAULT PRIVILEGES',
  '- roles: roles and their memberships',
  '- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins',
  '- rows: the data in tables, large objects and planner statistics',
  ''
];

describe('checkedFold', () => {
  test('is a closed dropdown whose closed line says the schemas compared of all, and the PostgreSQL', () => {
    const lines = checkedFold(
      recordFor({
        schemas: {
          compared: ['public', 'ref'],
          notCompared: ['auth', 'extensions', 'util'],
          notFound: []
        }
      }),
      BARE,
      { schemas: 3, tables: 0 }
    );

    expect(lines.slice(0, 3)).toEqual([
      '<details>',
      '<summary>What was checked: 2 of 5 schemas, on PostgreSQL 18.7</summary>',
      ''
    ]);
    expect(lines.slice(-2)).toEqual(['</details>', '']);
  });

  test('counts the schemas really compared, not the ones the config lists that no migration makes', () => {
    const lines = checkedFold(
      recordFor({ schemas: { compared: ['public'], notCompared: ['auth'], notFound: ['pubic'] } }),
      BARE,
      { schemas: 1, tables: 0 }
    );

    expect(lines[1]).toBe(
      '<summary>What was checked: 1 of 2 schemas, on PostgreSQL 18.7</summary>'
    );
  });

  test('says in the closed line and in a part of its own that the pull request took schemas off the list', () => {
    const lines = checkedFold(
      recordFor({
        schemas: {
          compared: ['public'],
          notCompared: ['billing'],
          notFound: [],
          removed: ['billing', 'audit']
        }
      }),
      BARE,
      { schemas: 5, tables: 0 }
    );

    expect(lines[1]).toBe(
      '<summary>What was checked: 1 of 2 schemas (this pull request took 2 off the list), on PostgreSQL 18.7</summary>'
    );

    const at = lines.indexOf('#### 2 schemas taken off the list by this pull request');

    expect(lines.slice(at, at + 5)).toEqual([
      '#### 2 schemas taken off the list by this pull request',
      '',
      '- `billing`',
      '- `audit`',
      ''
    ]);
  });

  test('puts the anchor the verdict links to on a line of its own, a blank line after it, then the title', () => {
    const lines = checkedFold(recordFor(), BARE, { schemas: 0, tables: 0 });
    const at = lines.indexOf('<a name="bfloo-not-checked"></a>');

    expect(lines.slice(at, at + 3)).toEqual([
      '<a name="bfloo-not-checked"></a>',
      '',
      '#### Not checked'
    ]);
  });

  test('says schema for one', () => {
    expect(checkedFold(recordFor(), BARE, { schemas: 0, tables: 0 })[1]).toBe(
      '<summary>What was checked: 1 of 1 schema, on PostgreSQL 18.7</summary>'
    );
  });

  test('makes the version safe to sit in the closed line', () => {
    expect(
      checkedFold(recordFor({ engineVersion: '18.7 <b>' }), BARE, { schemas: 0, tables: 0 })[1]
    ).toBe('<summary>What was checked: 1 of 1 schema, on PostgreSQL 18.7 &lt;b&gt;</summary>');
  });

  test('draws each part with its title, the count first, and one name a line under it', () => {
    const lines = inside(
      checkedFold(
        recordFor({
          schemas: {
            compared: ['public', 'ref'],
            notCompared: ['auth', 'extensions'],
            notFound: ['pubic']
          }
        }),
        BARE,
        { schemas: 2, tables: 0 }
      )
    );

    expect(lines.slice(0, 20)).toEqual([
      '#### 2 schemas compared',
      '',
      '- `public`',
      '- `ref`',
      '',
      '#### 1 schema not found',
      '',
      '- `pubic`',
      '',
      '#### 2 schemas not compared',
      '',
      '- `auth`',
      '- `extensions`',
      '',
      ...CHECKED.slice(0, 6)
    ]);
  });

  test('says what was checked and not checked, one kind a line, then how it was run', () => {
    const lines = inside(checkedFold(recordFor(), BARE, { schemas: 0, tables: 0 }));

    expect(lines.slice(4, 4 + CHECKED.length)).toEqual(CHECKED);
    expect(lines[4 + CHECKED.length]).toBe('#### How it was run');
    expect(lines.at(-1)).toBe('- Bfloo CLI 0.0.0-dev');
  });

  test('leaves out a part with nothing in it', () => {
    const text = checkedFold(recordFor(), BARE, { schemas: 0, tables: 0 }).join('\n');

    expect(text).not.toContain('not found');
    expect(text).not.toContain('not compared');
    expect(text).not.toContain('references into');
  });

  test('puts the git submodules line last in what was not checked, when the repository has some', () => {
    const lines = inside(
      checkedFold(recordFor({ submodules: true }), BARE, { schemas: 0, tables: 0 })
    );
    const at = lines.indexOf('- rows: the data in tables, large objects and planner statistics');

    expect(lines.slice(at, at + 3)).toEqual([
      '- rows: the data in tables, large objects and planner statistics',
      '- migrations inside a git submodule: the replay does not check submodules out',
      ''
    ]);
  });

  test('shows a name the snapshot’s table lacks as the name itself, with no covers', () => {
    const lines = inside(
      checkedFold(
        // A record of another version, whose lists name kinds this version's table lacks
        {
          ...recordFor(),
          checked: ['tables', 'event_streams'],
          notChecked: ['views', 'tenants']
        },
        BARE,
        { schemas: 0, tables: 0 }
      )
    );

    expect(lines).toContain('- tables: plain and partitioned tables, and their partitions');
    expect(lines).toContain('- event_streams');
    expect(lines).toContain(
      '- views: views and materialized views, and the indexes of a materialized view'
    );
    expect(lines).toContain('- tenants');
  });

  test('says no submodule line when the repository has none', () => {
    expect(checkedFold(recordFor(), BARE, { schemas: 0, tables: 0 }).join('\n')).not.toContain(
      'git submodule'
    );
  });

  describe('the references into schemas not compared', () => {
    test('counts them all and says how many are new in this change and listed above, and how many unchanged', () => {
      const lines = checkedFold(
        recordFor({
          references: [
            referenceOf(true),
            referenceOf(true),
            ...Array.from({ length: 18 }, () => referenceOf(false))
          ]
        }),
        BARE,
        { schemas: 0, tables: 0 }
      );

      expect(lines).toContain('#### 20 references into schemas not compared');
      expect(lines).toContain('- 2 new in this change, listed in the dropdown above');
      expect(lines).toContain('- 18 unchanged');
    });

    test('says none are new, and leaves out the unchanged line when there are none unchanged', () => {
      const none = checkedFold(
        recordFor({ references: [referenceOf(false), referenceOf(false)] }),
        BARE,
        { schemas: 0, tables: 0 }
      );
      const all = checkedFold(recordFor({ references: [referenceOf(true)] }), BARE, {
        schemas: 0,
        tables: 0
      });

      expect(none).toContain('#### 2 references into schemas not compared');
      expect(none).toContain('- none new in this change');
      expect(none).toContain('- 2 unchanged');
      expect(all).toContain('#### 1 reference into schemas not compared');
      expect(all).toContain('- 1 new in this change, listed in the dropdown above');
      expect(all.join('\n')).not.toContain('unchanged');
    });
  });

  describe('the tables not compared', () => {
    // One table of each reason, and a Rails table among several tools
    const left: SnapshotLeftOut[] = [
      { namespace: 'public', name: 'schema_migrations', why: 'bookkeeping', tool: 'Rails' },
      { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
      { namespace: 'geo', name: 'spatial_ref_sys', why: 'extension', extension: 'postgis' }
    ];

    test('names each table, in a code span, with why in a few words', () => {
      const lines = checkedFold(recordFor({ headLeftOut: left }), BARE, { schemas: 0, tables: 3 });

      expect(lines).toContain('#### 3 tables not compared');
      expect(lines).toContain("- `bfloo.runs`, the Bfloo CLI's own table");
      expect(lines).toContain('- `geo.spatial_ref_sys`, made by the extension `postgis`');
      expect(lines).toContain("- `schema_migrations`, a migration tool's own table");
    });

    test('says table for one', () => {
      expect(
        checkedFold(recordFor({ headLeftOut: left.slice(0, 1) }), BARE, { schemas: 0, tables: 1 })
      ).toContain('#### 1 table not compared');
    });

    test('says the migration tool’s own table whichever tools share the name', () => {
      const lines = checkedFold(
        recordFor({
          headLeftOut: [
            {
              namespace: 'public',
              name: 'schema_migrations',
              why: 'bookkeeping',
              tool: 'Rails, golang-migrate, dbmate and Ecto'
            }
          ]
        }),
        BARE,
        { schemas: 0, tables: 1 }
      );

      expect(lines).toContain("- `schema_migrations`, a migration tool's own table");
    });
  });

  describe('the lists cut to their first names', () => {
    // Five schemas and three tables not compared
    const record = recordFor({
      schemas: {
        compared: ['public'],
        notCompared: ['a', 'b', 'c', 'd', 'e'],
        notFound: []
      },
      headLeftOut: [
        { namespace: 'public', name: 't1', why: 'bfloo' },
        { namespace: 'public', name: 't2', why: 'bfloo' },
        { namespace: 'public', name: 't3', why: 'bfloo' }
      ]
    });

    test('keeps the first names of each and counts the rest, the title’s count whole', () => {
      const lines = checkedFold(record, BARE, { schemas: 2, tables: 1 });

      expect(lines).toContain('#### 5 schemas not compared');
      expect(lines).toContain('- `a`');
      expect(lines).toContain('- `b`');
      expect(lines).not.toContain('- `c`');
      expect(lines).toContain("- and 3 more, in this run's job summary");
      expect(lines).toContain('#### 3 tables not compared');
      expect(lines).toContain("- `t1`, the Bfloo CLI's own table");
      expect(lines).not.toContain("- `t2`, the Bfloo CLI's own table");
      expect(lines).toContain("- and 2 more, in this run's job summary");
    });

    test('links the count to the run when its address is given', () => {
      const lines = checkedFold(
        record,
        BARE,
        { schemas: 4, tables: 3 },
        'https://github.com/o/r/actions/runs/9'
      );

      expect(lines).toContain(
        "- and 1 more, in [this run's job summary](https://github.com/o/r/actions/runs/9)"
      );
    });

    test('shows the title alone with the count when it shows none', () => {
      const lines = checkedFold(record, BARE, { schemas: 0, tables: 0 });
      const at = lines.indexOf('#### 5 schemas not compared');

      expect(lines.slice(at, at + 4)).toEqual([
        '#### 5 schemas not compared',
        '',
        "- and 5 more, in this run's job summary",
        ''
      ]);
    });

    test('never cuts the schemas compared or not found', () => {
      const lines = checkedFold(
        recordFor({
          schemas: { compared: ['a', 'b', 'c'], notCompared: [], notFound: ['x', 'y'] }
        }),
        BARE,
        { schemas: 0, tables: 0 }
      );

      expect(lines).toContain('- `c`');
      expect(lines).toContain('- `y`');
    });
  });
});
