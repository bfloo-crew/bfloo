// `reviewRecordOf`: a pull request with no changes, findings of each severity, the counts and the
// outcome, the merge of the two left-out lists, and a JSON round trip

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import type { Finding } from '../findings/types.ts';
import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import {
  at,
  CHANGES,
  FINDINGS,
  found,
  recordChangeFor,
  recordOf,
  STARTED_RUN
} from './review.fixtures.ts';
import { columnOf, snapshotOf, tableOf } from './sql.fixtures.ts';
import type {
  AcceptedEntry,
  RecordFinding,
  RecordReference,
  RecordRun,
  ReviewRecord
} from './types.ts';

// A reference of a record: a foreign key of `public.profiles` onto `auth.users (id)`
const REFERENCE: RecordReference = {
  target: { schema: 'auth', name: ['users', 'id'] },
  from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
  kind: 'foreign_key',
  added: null
};

// A finding as a record holds it: with its sentence and its link, and `accepted` as given (not
// accepted, unless said)
function withWords(finding: Finding, accepted: RecordFinding['accepted'] = null): RecordFinding {
  return {
    ...finding,
    changes: finding.changes.map(recordChangeFor),
    sentence: findingSentence(finding),
    docs: findingDocs(finding.code, '0.0.0-dev'),
    accepted
  };
}

// The line of the entry that accepted a finding; 0 for a finding the file did not accept
function entryLineOf({ accepted }: RecordFinding): number {
  return accepted?.by === 'file' ? accepted.entry.line : 0;
}

// An entry of the file as the record holds it: where it is, why, and whether it is new
function entryOf(parts: Partial<AcceptedEntry> = {}): AcceptedEntry {
  return { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true, ...parts };
}

describe('reviewRecordOf', () => {
  test('a pull request with no changes passes, with nothing counted', () => {
    expect(recordOf()).toEqual({
      formatVersion: 1,
      bflooVersion: '0.0.0-dev',
      base: { ref: 'main', commit: 'a'.repeat(40) },
      head: { ref: 'feat/x', commit: 'b'.repeat(40) },
      database: null,
      engineVersion: '16.11',
      submodules: false,
      run: STARTED_RUN,
      schemas: { compared: ['public'], notCompared: [], notFound: [] },
      references: [],
      changes: [],
      findings: [],
      leftOut: [],
      checked: ['tables', 'columns', 'constraints', 'indexes', 'enum_types'],
      notChecked: [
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
      ],
      counts: { danger: 0, warning: 0, note: 0, accepted: 0 },
      outcome: 'passed'
    });
  });

  test('names what a snapshot reads and does not read, as its lists say', () => {
    const record = recordOf({ findings: [FINDINGS['column-dropped']] });

    expect(record.checked).toEqual(SNAPSHOT_CHECKED.map((item) => item.name));
    expect(record.notChecked).toEqual(SNAPSHOT_NOT_CHECKED.map((item) => item.name));
  });

  test('holds the PostgreSQL version the replay ran on, in full as the server named it', () => {
    expect(recordOf({ engineVersion: '16.4' }).engineVersion).toBe('16.4');
    expect(recordOf().engineVersion).toBe('16.11');
  });

  test('holds whether the repository has git submodules, as it was given', () => {
    expect(recordOf({ submodules: true }).submodules).toBe(true);
    expect(recordOf({ submodules: false }).submodules).toBe(false);
  });

  test('holds the references it was given, in the order it was given them', () => {
    const references = [
      { ...REFERENCE, added: true },
      { ...REFERENCE, kind: 'default' as const, added: false }
    ];

    expect(recordOf({ references }).references).toEqual(references);
  });

  test('holds the database the run checked, or null when it named none', () => {
    expect(recordOf({ database: 'analytics' }).database).toBe('analytics');
    expect(recordOf().database).toBeNull();
  });

  test('says on the finding which entry accepted it, and null on the others', () => {
    const entry = entryOf();
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];

    const record = recordOf({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry }]
    });

    expect(record.findings).toEqual([
      withWords(FINDINGS['column-dropped'], { by: 'file', match: 'exact', entry }),
      withWords(FINDINGS['table-renamed'])
    ]);
  });

  test('says on the finding how the entry matched, and keeps the entry’s own from', () => {
    const entry = { ...entryOf(), from: 'bigint' };

    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'final_type', entry }]
    });

    expect(record.findings[0]?.accepted).toEqual({ by: 'file', match: 'final_type', entry });
  });

  test('holds no list of accepted findings beside the findings', () => {
    const entry = entryOf();
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry }]
    });

    expect(Object.keys(record)).not.toContain('accepted');
  });

  test('says on the finding whether its entry is new or earlier', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: [
        {
          finding: findings[0] ?? FINDINGS['column-dropped'],
          match: 'exact',
          entry: entryOf({ new: true })
        },
        {
          finding: findings[1] ?? FINDINGS['table-dropped'],
          match: 'exact',
          entry: entryOf({ new: false })
        }
      ]
    });

    expect(record.findings.map(({ accepted }) => accepted)).toEqual([
      { by: 'file', match: 'exact', entry: entryOf({ new: true }) },
      { by: 'file', match: 'exact', entry: entryOf({ new: false }) }
    ]);
  });

  test('passes when every danger is accepted, the counts still holding them', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: findings.map((finding) => ({ finding, match: 'exact', entry: entryOf() }))
    });

    expect(record.outcome).toBe('passed');
    expect(record.counts.danger).toBe(2);
    expect(record.counts.accepted).toBe(2);
  });

  test('fails when one danger is not accepted, though another is', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: entryOf() }]
    });

    expect(record.outcome).toBe('failed');
    expect(record.counts.accepted).toBe(1);
    expect(record.findings.map(({ accepted }) => accepted === null)).toEqual([false, true]);
  });

  test('marks the accepted findings in the findings’ order, whatever order they are given', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: [...findings]
        .reverse()
        .map((finding, at) => ({ finding, match: 'exact', entry: entryOf({ line: at + 1 }) }))
    });

    expect(record.findings.map(({ code }) => code)).toEqual(['column-dropped', 'table-dropped']);
    expect(record.findings.map(entryLineOf)).toEqual([2, 1]);
  });

  test('counts the findings of each severity, and none accepted', () => {
    const findings = [
      found('column-dropped', 'danger', 'a'),
      found('table-dropped', 'danger', null),
      found('column-renamed', 'warning', 'b'),
      found('default-removed', 'note', 'c')
    ];

    expect(recordOf({ findings }).counts).toEqual({
      danger: 2,
      warning: 1,
      note: 1,
      accepted: 0
    });
  });

  test('counts every accepted finding, whatever its severity', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];

    const record = recordOf({
      findings,
      accepted: findings.map((finding) => ({ finding, match: 'exact', entry: entryOf() }))
    });

    expect(record.counts).toEqual({ danger: 1, warning: 1, note: 0, accepted: 2 });
  });

  test('fails when a finding is a danger', () => {
    expect(recordOf({ findings: [FINDINGS['column-dropped']] }).outcome).toBe('failed');
  });

  test('passes with warnings and notes only, whatever their number', () => {
    const findings = [FINDINGS['table-renamed'], FINDINGS['identity-added']];

    expect(recordOf({ findings }).outcome).toBe('passed');
  });

  test('counts an enum finding by its severity, and fails on a removed label', () => {
    const findings = [FINDINGS['enum-label-removed'], FINDINGS['enum-renamed']];
    const record = recordOf({ findings });

    expect(record.counts).toEqual({ danger: 1, warning: 1, note: 0, accepted: 0 });
    expect(record.outcome).toBe('failed');
  });

  test('passes with an enum warning only, and keeps the finding with its enum type', () => {
    const findings = [FINDINGS['enum-moved']];
    const record = recordOf({ findings });

    expect(record.outcome).toBe('passed');
    expect(record.findings).toEqual(findings.map((finding) => withWords(finding)));
    expect(record.findings[0]).toHaveProperty('enumType', { namespace: 'audit', name: 'status' });
  });

  test('gives each finding its Markdown sentence and the link to its section', () => {
    const record = recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['enum-renamed']] });

    expect(record.findings.map((finding) => finding.sentence)).toEqual([
      findingSentence(FINDINGS['column-dropped']),
      findingSentence(FINDINGS['enum-renamed'])
    ]);
    expect(record.findings.map((finding) => finding.sentence)).toEqual([
      expect.stringContaining('`users.email`'),
      expect.stringContaining('`state`')
    ]);
    expect(record.findings.map((finding) => finding.docs)).toEqual([
      `${FINDINGS_DOCS}#column-dropped`,
      `${FINDINGS_DOCS}#enum-renamed`
    ]);
  });

  test('links each finding at the tag of the release that made the record, not the build’s', () => {
    const record = recordOf({ version: '0.1.0', findings: [FINDINGS['column-dropped']] });

    expect(record.findings[0]?.docs).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/findings.md#column-dropped'
    );
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'gives $code a sentence and a link',
    ({ code }) => {
      const [finding] = recordOf({ findings: [FINDINGS[code]] }).findings;

      expect(finding?.sentence).toBe(findingSentence(FINDINGS[code]));
      expect(finding?.docs).toBe(`${FINDINGS_DOCS}#${code}`);
    }
  );

  test('keeps the changes and the findings as given, in order', () => {
    const changes = [CHANGES['table-added'], CHANGES['column-removed']];
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];
    const record = recordOf({ changes, findings });

    expect(record.changes).toEqual(changes.map(recordChangeFor));
    expect(record.findings).toEqual(findings.map((finding) => withWords(finding)));
  });

  test('gives each change the SQL that makes it, one statement to a line', () => {
    const changes = [CHANGES['column-removed'], CHANGES['column-renamed']];

    const record = recordOf({ changes });

    expect(record.changes.map((change) => change.sql)).toEqual([
      'ALTER TABLE public.users DROP COLUMN email;',
      'ALTER TABLE public.users RENAME COLUMN full_name TO name;'
    ]);
  });

  test('writes the SQL of a change from the snapshots the record is given', () => {
    const table = tableOf(1, 'users', [columnOf('id', 'integer', { notNull: true })]);

    const record = recordOf({
      changes: [{ type: 'table-added', table: at('users'), tableKind: 'table' }],
      snapshots: { before: snapshotOf(), after: snapshotOf([table]) }
    });

    expect(record.changes.map((change) => change.sql)).toEqual([
      'CREATE TABLE public.users (id integer NOT NULL);'
    ]);
  });

  test('gives the changes of a finding the same SQL as the record’s', () => {
    const change = CHANGES['column-removed'];
    const finding = { ...FINDINGS['column-dropped'], changes: [change] };

    const record = recordOf({ changes: [change], findings: [finding] });

    expect(record.findings[0]?.changes.map((one) => one.sql)).toEqual([
      'ALTER TABLE public.users DROP COLUMN email;'
    ]);
  });

  test('writes SQL for the major the replay ran on', () => {
    const change: Change = {
      type: 'column-changed',
      table: at('users'),
      column: { name: 'total' },
      fields: { generated: { before: 'a + b', after: 'a * b' } },
      generation: { kind: 'stored', expression: 'a * b', notNull: false }
    };
    const total = columnOf('total', 'integer', { generated: 'a * b', generatedKind: 'stored' });
    const snapshots = {
      before: snapshotOf(),
      after: snapshotOf([tableOf(1, 'users', [total])])
    };

    const older = recordOf({ changes: [change], snapshots, engineVersion: '16.4' });
    const newer = recordOf({ changes: [change], snapshots, engineVersion: '17.0' });

    expect(newer.changes.map((one) => one.sql)).toEqual([
      'ALTER TABLE public.users ALTER COLUMN total SET EXPRESSION AS (a * b);'
    ]);
    expect(older.changes.map((one) => one.sql.split('\n')[1])).toEqual([
      'ALTER TABLE public.users DROP COLUMN total, ADD COLUMN total integer GENERATED ALWAYS AS (a * b) STORED;'
    ]);
  });

  test('merges both snapshots left-out lists, each table once, ordered by place', () => {
    const migrations: SnapshotLeftOut = {
      namespace: 'public',
      name: '_prisma_migrations',
      why: 'bookkeeping',
      tool: 'Prisma'
    };
    const spatial: SnapshotLeftOut = {
      namespace: 'public',
      name: 'spatial_ref_sys',
      why: 'extension',
      extension: 'postgis'
    };
    const own: SnapshotLeftOut = { namespace: 'bfloo', name: 'runs', why: 'bfloo' };
    const record = recordOf({
      baseLeftOut: [spatial, migrations],
      headLeftOut: [own, { ...migrations }, spatial]
    });

    expect(record.leftOut).toEqual([own, migrations, spatial]);
  });

  test('keeps two reasons for one table apart', () => {
    const one: SnapshotLeftOut = { namespace: 'a', name: 't', why: 'extension', extension: 'x' };
    const two: SnapshotLeftOut = { namespace: 'a', name: 't', why: 'extension', extension: 'y' };

    expect(recordOf({ baseLeftOut: [one], headLeftOut: [two] }).leftOut).toEqual([one, two]);
  });

  test('keeps two bookkeeping tools for one table apart', () => {
    const prisma: SnapshotLeftOut = {
      namespace: 'public',
      name: 'migrations',
      why: 'bookkeeping',
      tool: 'Prisma'
    };
    const rails: SnapshotLeftOut = { ...prisma, tool: 'Rails' };

    expect(recordOf({ baseLeftOut: [prisma], headLeftOut: [rails] }).leftOut).toEqual([
      prisma,
      rails
    ]);
  });

  test('keeps a bfloo entry and an extension entry for one place apart', () => {
    const own: SnapshotLeftOut = { namespace: 'a', name: 't', why: 'bfloo' };
    const extension: SnapshotLeftOut = {
      namespace: 'a',
      name: 't',
      why: 'extension',
      extension: 'x'
    };

    expect(recordOf({ baseLeftOut: [own], headLeftOut: [extension] }).leftOut).toEqual([
      own,
      extension
    ]);
  });

  test('orders left-out names by their bytes, not by locale', () => {
    const names = ['alpha', '_x', 'Zeta'];
    const leftOut = names.map((name): SnapshotLeftOut => ({ namespace: 'a', name, why: 'bfloo' }));
    const record = recordOf({ baseLeftOut: leftOut });

    // Byte order puts capitals, then `_`, before lower case; a locale order would put `_x` first
    expect(record.leftOut.map((item) => item.name)).toEqual(['Zeta', '_x', 'alpha']);
    expect([...names].sort((a, b) => a.localeCompare(b))).not.toEqual(['Zeta', '_x', 'alpha']);
  });

  test('holds the schemas the run compared and did not, as the run gave them', () => {
    const schemas = {
      compared: ['public'],
      notCompared: ['auth'],
      notFound: ['pubic']
    };

    expect(recordOf({ schemas }).schemas).toEqual(schemas);
  });

  test.each<{ way: string; run: RecordRun }>([
    {
      way: 'a database started from an image the option chose, a submodule or two moved',
      run: {
        majorFrom: 'option',
        image: { name: 'postgres:17', digest: null, from: 'option' },
        database: 'started',
        submodulesMoved: ['b/lib', 'vendor/lib'],
        migrationFilesChanged: true,
        migrationsRemoved: ['db/migrations/002_drop.sql'],
        migrationsEdited: ['db/migrations/001_init.sql'],
        baseTakenAsEmpty: true
      }
    },
    {
      way: 'a database given, which started no image',
      run: {
        majorFrom: 'database',
        image: null,
        database: 'given',
        submodulesMoved: [],
        migrationFilesChanged: false,
        migrationsRemoved: [],
        migrationsEdited: [],
        baseTakenAsEmpty: false
      }
    }
  ])('holds how the run was made as the run gave it: $way', ({ run }) => {
    expect(recordOf({ run }).run).toEqual(run);
  });

  test('survives a JSON round trip unchanged', () => {
    const record = recordOf({
      changes: Object.values(CHANGES),
      findings: Object.values(FINDINGS),
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });
    const again: ReviewRecord = JSON.parse(JSON.stringify(record));

    expect(again).toEqual(record);
  });
});
