// `gateRecordOf`: a run with nothing to block, drift, danger with and without `--accept-danger`
// and the file's entries (drift never accepted), what was accepted and by which way, the target's
// database and left-out tables, what the run counted of the target for each finding (`rows`), and
// a JSON round trip

import { describe, expect, test } from 'bun:test';

import type { Finding } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import {
  CHANGES,
  FINDINGS,
  gateRecordWith,
  recordChangeFor,
  STARTED_RUN
} from './review.fixtures.ts';
import type { FindingRows, GateFinding, RecordRun } from './types.ts';

// The entry of the file that accepts a danger in these specs
const ENTRY = { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true };

// What a run counted for a finding that has NULLs: 12 of 48,310 rows, under a renamed column's name
const FOUND: FindingRows = {
  counted: 'null',
  count: 12,
  changed: null,
  sequenceValue: null,
  tableRows: 48_310,
  values: null,
  nameInTarget: 'public.orders.shipped',
  query: 'SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;',
  notCounted: null
};

// What a run says of a finding it could not count: no number, and the reason
const NOT_COUNTED: FindingRows = {
  counted: 'all',
  count: null,
  changed: null,
  sequenceValue: null,
  tableRows: null,
  values: null,
  nameInTarget: null,
  query: null,
  notCounted: 'gave_way'
};

// A finding as a gate's record holds it: with its sentence and its link, how it was accepted (not,
// unless said) and what was counted for it (nothing, unless said)
function withWords(
  finding: Finding,
  accepted: GateFinding['accepted'] = null,
  rows: GateFinding['rows'] = null
): GateFinding {
  return {
    ...finding,
    changes: finding.changes.map(recordChangeFor),
    sentence: findingSentence(finding),
    docs: findingDocs(finding.code, '0.0.0-dev'),
    accepted,
    rows
  };
}

describe('gateRecordOf', () => {
  test('holds the schemas the run compared and did not, as the run gave them', () => {
    const schemas = { compared: ['public'], notCompared: ['auth', 'vault'], notFound: [] };

    expect(gateRecordWith({ schemas }).schemas).toEqual(schemas);
  });

  test('holds how the run was made, as the run gave it', () => {
    const run: RecordRun = {
      majorFrom: 'database',
      image: { name: 'postgres:17', digest: null, from: 'config' },
      database: 'started',
      submodulesMoved: ['vendor/lib'],
      migrationFilesChanged: true,
      migrationsRemoved: ['db/migrations/002_drop.sql'],
      migrationsEdited: ['db/migrations/001_init.sql'],
      baseTakenAsEmpty: true
    };

    expect(gateRecordWith({ run }).run).toEqual(run);
    expect(gateRecordWith().run).toEqual(STARTED_RUN);
  });

  test('holds the references it was given, each with `added` null, as the run gave them', () => {
    const references = [
      {
        target: { schema: 'auth', name: ['users', 'id'] },
        from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
        kind: 'foreign_key' as const,
        added: null
      }
    ];

    expect(gateRecordWith({ references }).references).toEqual(references);
  });

  test('holds whether the repository has git submodules, as the review record does', () => {
    expect(gateRecordWith({ submodules: true }).submodules).toBe(true);
    expect(gateRecordWith().submodules).toBe(false);
  });

  test('puts `deployed` where the review record puts `base`, in its keys order', () => {
    expect(Object.keys(gateRecordWith()).slice(0, 4)).toEqual([
      'formatVersion',
      'bflooVersion',
      'deployed',
      'head'
    ]);
  });

  test('passes a run with no drift and no findings, with the review record fields', () => {
    expect(gateRecordWith()).toEqual({
      formatVersion: 1,
      bflooVersion: '0.0.0-dev',
      deployed: { ref: 'main', commit: 'a'.repeat(40) },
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
      environment: 'production',
      drift: [],
      outcome: 'passed'
    });
  });

  test('passes with warnings and notes only', () => {
    const findings = [FINDINGS['table-renamed'], FINDINGS['identity-added']];

    expect(gateRecordWith({ findings }).outcome).toBe('passed');
  });

  test('passes with constraint, index and partition findings, none of them a danger', () => {
    const findings = [
      FINDINGS['constraint-removed'],
      FINDINGS['unique-index-added'],
      FINDINGS['index-added'],
      FINDINGS['partition-attached']
    ];
    const record = gateRecordWith({ findings });

    expect(record.outcome).toBe('passed');
    expect(record.counts).toEqual({ danger: 0, warning: 3, note: 1, accepted: 0 });
    expect(record.findings.every(({ accepted }) => accepted === null)).toBe(true);
  });

  test('blocks on drift, which the findings do not change', () => {
    const record = gateRecordWith({ drift: [CHANGES['column-added']] });

    expect(record.outcome).toBe('blocked');
    expect(record.drift).toEqual([CHANGES['column-added']]);
  });

  test('blocks on a danger finding, accepting nothing', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']] });

    expect(record.outcome).toBe('blocked');
    expect(record.findings.map(({ accepted }) => accepted)).toEqual([null]);
    expect(record.counts.accepted).toBe(0);
  });

  test('lets a danger finding through with --accept-danger, and says which', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];
    const record = gateRecordWith({ findings, acceptDanger: true });

    expect(record.outcome).toBe('passed');
    expect(record.findings).toEqual([
      withWords(FINDINGS['column-dropped'], { by: 'flag' }),
      withWords(FINDINGS['table-renamed'])
    ]);
    expect(record.counts).toEqual({ danger: 1, warning: 1, note: 0, accepted: 1 });
  });

  test('keeps an accepted finding’s sentence and link', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true });

    expect(record.findings[0]?.sentence).toBe(findingSentence(FINDINGS['column-dropped']));
    expect(record.findings[0]?.docs).toBe(findingDocs('column-dropped', '0.0.0-dev'));
  });

  test('links each finding at the tag of the release that made the record, not the build’s', () => {
    const record = gateRecordWith({ version: '0.1.0', findings: [FINDINGS['column-dropped']] });

    expect(record.findings[0]?.docs).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/findings.md#column-dropped'
    );
  });

  test('holds no list of accepted findings beside the findings', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true });

    expect(Object.keys(record)).not.toContain('accepted');
  });

  test('lets a danger the file accepts through with no flag, saying which entry did', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];
    const record = gateRecordWith({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }]
    });

    expect(record.outcome).toBe('passed');
    expect(record.findings).toEqual([
      withWords(FINDINGS['column-dropped'], { by: 'file', match: 'exact', entry: ENTRY }),
      withWords(FINDINGS['table-renamed'])
    ]);
  });

  test('keeps whether the entry is new or earlier on the finding', () => {
    const entry = { ...ENTRY, new: false };
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry }]
    });

    expect(record.findings[0]?.accepted).toEqual({ by: 'file', match: 'exact', entry });
  });

  test('says how the entry matched, and holds the entry’s own from for a final-type match', () => {
    const entry = { ...ENTRY, from: 'bigint' };
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'final_type', entry }]
    });

    expect(record.findings[0]?.accepted).toEqual({ by: 'file', match: 'final_type', entry });
  });

  test('says `file`, not `flag`, for a danger the file accepts even when the flag is given', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }],
      acceptDanger: true
    });

    expect(record.findings.map(({ accepted }) => accepted?.by)).toEqual(['file']);
  });

  test('accepts the dangers the file does not with the flag, each saying its own way, in order', () => {
    const findings = [FINDINGS['table-dropped'], FINDINGS['column-dropped']];
    const record = gateRecordWith({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }],
      acceptDanger: true
    });

    expect(record.outcome).toBe('passed');
    expect(record.findings.map(({ code, accepted }) => [code, accepted?.by])).toEqual([
      ['table-dropped', 'flag'],
      ['column-dropped', 'file']
    ]);
    expect(record.counts.accepted).toBe(2);
  });

  test('blocks on a danger neither way accepts, though the file accepts another', () => {
    const findings = [FINDINGS['table-dropped'], FINDINGS['column-dropped']];
    const record = gateRecordWith({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }]
    });

    expect(record.outcome).toBe('blocked');
    expect(record.findings.map(({ accepted }) => accepted === null)).toEqual([true, false]);
    expect(record.counts).toEqual({ danger: 2, warning: 0, note: 0, accepted: 1 });
  });

  test('blocks on drift whatever the file accepts', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }]
    });

    expect(record.outcome).toBe('blocked');
    expect(record.counts.accepted).toBe(1);
  });

  test('holds the target’s database, which the matching used', () => {
    expect(gateRecordWith({ database: 'main' }).database).toBe('main');
  });

  test('blocks on a removed enum label, and lets it through with --accept-danger', () => {
    const findings = [FINDINGS['enum-label-removed'], FINDINGS['enum-renamed']];
    const blocked = gateRecordWith({ findings });
    const accepted = gateRecordWith({ findings, acceptDanger: true });

    expect(blocked.outcome).toBe('blocked');
    expect(blocked.counts).toEqual({ danger: 1, warning: 1, note: 0, accepted: 0 });
    expect(accepted.outcome).toBe('passed');
    expect(accepted.findings[0]).toEqual(withWords(FINDINGS['enum-label-removed'], { by: 'flag' }));
  });

  test('never accepts drift, with --accept-danger or without', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });

    expect(record.outcome).toBe('blocked');
  });

  test('merges a table only the target, only the base or only the head leaves out', () => {
    const fromTarget: SnapshotLeftOut = {
      namespace: 'public',
      name: 'spatial_ref_sys',
      why: 'extension',
      extension: 'postgis'
    };
    const fromBase: SnapshotLeftOut = {
      namespace: 'public',
      name: 'schema_migrations',
      why: 'bookkeeping',
      tool: 'Rails, golang-migrate, dbmate and Ecto'
    };
    const fromHead: SnapshotLeftOut = {
      namespace: 'audit',
      name: 'versions',
      why: 'bookkeeping',
      tool: 'Django'
    };

    const record = gateRecordWith({
      targetLeftOut: [fromTarget],
      baseLeftOut: [fromBase],
      headLeftOut: [fromHead]
    });

    expect(record.leftOut).toEqual([fromHead, fromBase, fromTarget]);
  });

  test('lists a table the base and the target both leave out once', () => {
    const migrations: SnapshotLeftOut = {
      namespace: 'public',
      name: '_prisma_migrations',
      why: 'bookkeeping',
      tool: 'Prisma'
    };

    expect(
      gateRecordWith({ targetLeftOut: [migrations], baseLeftOut: [migrations] }).leftOut
    ).toEqual([migrations]);
  });

  test('gives each finding the rows counted for its place, and null to one with none', () => {
    const findings = [
      FINDINGS['not-null-added'],
      FINDINGS['table-renamed'],
      FINDINGS['not-null-validated']
    ];
    const rows = new Map([
      [0, FOUND],
      [2, NOT_COUNTED]
    ]);

    const record = gateRecordWith({ findings, rows });

    expect(record.findings).toEqual([
      withWords(FINDINGS['not-null-added'], null, FOUND),
      withWords(FINDINGS['table-renamed']),
      withWords(FINDINGS['not-null-validated'], null, NOT_COUNTED)
    ]);
  });

  test('gives every finding `rows: null` when the run counted nothing', () => {
    const findings = [FINDINGS['not-null-added'], FINDINGS['column-dropped']];

    const record = gateRecordWith({ findings });

    expect(record.findings.map(({ rows }) => rows)).toEqual([null, null]);
  });

  test('ignores rows counted for a place that is no finding’s', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added']],
      rows: new Map([[3, FOUND]])
    });

    expect(record.findings.map(({ rows }) => rows)).toEqual([null]);
  });

  test('keeps `rows` on a finding the flag accepts, and the outcome as without the count', () => {
    const findings = [FINDINGS['not-null-added']];
    const rows = new Map([[0, FOUND]]);

    const counted = gateRecordWith({ findings, rows, acceptDanger: true });
    const uncounted = gateRecordWith({ findings, acceptDanger: true });

    expect(counted.findings).toEqual([
      withWords(FINDINGS['not-null-added'], { by: 'flag' }, FOUND)
    ]);
    expect(counted.outcome).toBe(uncounted.outcome);
    expect(counted.counts).toEqual(uncounted.counts);
  });

  test('blocks on a danger whatever was counted for it, even no row holding NULL', () => {
    const none: FindingRows = { ...FOUND, count: 0, query: null, nameInTarget: null };

    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added']],
      rows: new Map([[0, none]])
    });

    expect(record.outcome).toBe('blocked');
  });

  test('puts `rows` last on a finding, after how it was accepted', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added']],
      rows: new Map([[0, FOUND]])
    });

    expect(Object.keys(record.findings[0] ?? {}).slice(-2)).toEqual(['accepted', 'rows']);
  });

  test('survives a JSON round trip unchanged', () => {
    const record = gateRecordWith({
      drift: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['not-null-added']],
      rows: new Map([[1, FOUND]]),
      acceptDanger: true
    });

    expect(JSON.parse(JSON.stringify(record))).toEqual(record);
  });
});
