// `reviewRecordOf`: a pull request with no changes, findings of each severity, the counts and the
// outcome, the merge of the two left-out lists, and a JSON round trip

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import type { Finding } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { FINDINGS_DOCS } from './constants.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import { CHANGES, FINDINGS, found, recordOf } from './review.fixtures.ts';
import type { RecordFinding, ReviewRecord } from './types.ts';

// A finding as a record holds it: with its sentence and its link
function withWords(finding: Finding): RecordFinding {
  return { ...finding, sentence: findingSentence(finding), docs: findingDocs(finding.code) };
}

describe('reviewRecordOf', () => {
  test('a pull request with no changes passes, with nothing counted', () => {
    expect(recordOf()).toEqual({
      formatVersion: 1,
      bflooVersion: '0.0.0-dev',
      base: { ref: 'main', commit: 'a'.repeat(40) },
      head: { ref: 'feat/x', commit: 'b'.repeat(40) },
      database: null,
      changes: [],
      findings: [],
      accepted: [],
      leftOut: [],
      counts: { danger: 0, warning: 0, note: 0 },
      outcome: 'passed'
    });
  });

  test('holds the database the run checked, or null when it named none', () => {
    expect(recordOf({ database: 'analytics' }).database).toBe('analytics');
    expect(recordOf().database).toBeNull();
  });

  test('says which entry accepted a danger, with the finding as the record holds it', () => {
    const entry = { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.' };
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];

    const record = recordOf({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], entry }]
    });

    expect(record.accepted).toEqual([
      { ...withWords(FINDINGS['column-dropped']), by: 'file', entry }
    ]);
  });

  test('passes when every danger is accepted, the counts still holding them', () => {
    const entry = { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.' };
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: findings.map((finding) => ({ finding, entry }))
    });

    expect(record.outcome).toBe('passed');
    expect(record.counts.danger).toBe(2);
    expect(record.accepted).toHaveLength(2);
  });

  test('fails when one danger is not accepted, though another is', () => {
    const entry = { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.' };
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: [{ finding: FINDINGS['column-dropped'], entry }]
    });

    expect(record.outcome).toBe('failed');
    expect(record.accepted.map(({ code }) => code)).toEqual(['column-dropped']);
  });

  test('lists the accepted dangers in the findings’ order, whatever order they are given', () => {
    const entry = { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.' };
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const record = recordOf({
      findings,
      accepted: [...findings].reverse().map((finding) => ({ finding, entry }))
    });

    expect(record.accepted.map(({ code }) => code)).toEqual(['column-dropped', 'table-dropped']);
  });

  test('counts the findings of each severity', () => {
    const findings = [
      found('column-dropped', 'danger', 'a'),
      found('table-dropped', 'danger', null),
      found('column-renamed', 'warning', 'b'),
      found('default-removed', 'note', 'c')
    ];

    expect(recordOf({ findings }).counts).toEqual({ danger: 2, warning: 1, note: 1 });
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

    expect(record.counts).toEqual({ danger: 1, warning: 1, note: 0 });
    expect(record.outcome).toBe('failed');
  });

  test('passes with an enum warning only, and keeps the finding with its enum type', () => {
    const findings = [FINDINGS['enum-moved']];
    const record = recordOf({ findings });

    expect(record.outcome).toBe('passed');
    expect(record.findings).toEqual(findings.map(withWords));
    expect(record.findings[0]).toHaveProperty('enumType', { namespace: 'audit', name: 'status' });
  });

  test('gives each finding the sentence the terminal prints and the link to its section', () => {
    const record = recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['enum-renamed']] });

    expect(record.findings.map((finding) => finding.sentence)).toEqual([
      findingSentence(FINDINGS['column-dropped']),
      findingSentence(FINDINGS['enum-renamed'])
    ]);
    expect(record.findings.map((finding) => finding.docs)).toEqual([
      `${FINDINGS_DOCS}#column-dropped`,
      `${FINDINGS_DOCS}#enum-renamed`
    ]);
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

    expect(record.changes).toEqual(changes);
    expect(record.findings).toEqual(findings.map(withWords));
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
