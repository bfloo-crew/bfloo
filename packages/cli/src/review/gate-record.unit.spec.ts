// `gateRecordOf`: a run with nothing to block, drift, danger with and without `--accept-danger`
// (drift never accepted), what was accepted, the target's left-out tables, and a JSON round trip

import { describe, expect, test } from 'bun:test';

import type { Finding } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { findingDocs } from './finding-docs.ts';
import { findingSentence } from './finding-words.ts';
import { CHANGES, FINDINGS, gateRecordWith } from './review.fixtures.ts';
import type { RecordFinding } from './types.ts';

// A finding as a record holds it: with its sentence and its link
function withWords(finding: Finding): RecordFinding {
  return { ...finding, sentence: findingSentence(finding), docs: findingDocs(finding.code) };
}

describe('gateRecordOf', () => {
  test('passes a run with no drift and no findings, with the review record fields', () => {
    expect(gateRecordWith()).toEqual({
      formatVersion: 1,
      bflooVersion: '0.0.0-dev',
      base: { ref: 'main', commit: 'a'.repeat(40) },
      head: { ref: 'feat/x', commit: 'b'.repeat(40) },
      changes: [],
      findings: [],
      leftOut: [],
      counts: { danger: 0, warning: 0, note: 0 },
      environment: 'production',
      drift: [],
      accepted: [],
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
    expect(record.counts).toEqual({ danger: 0, warning: 3, note: 1 });
    expect(record.accepted).toEqual([]);
  });

  test('blocks on drift, which the findings do not change', () => {
    const record = gateRecordWith({ drift: [CHANGES['column-added']] });

    expect(record.outcome).toBe('blocked');
    expect(record.drift).toEqual([CHANGES['column-added']]);
  });

  test('blocks on a danger finding, accepting nothing', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']] });

    expect(record.outcome).toBe('blocked');
    expect(record.accepted).toEqual([]);
  });

  test('lets a danger finding through with --accept-danger, and says which', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-renamed']];
    const record = gateRecordWith({ findings, acceptDanger: true });

    expect(record.outcome).toBe('passed');
    expect(record.accepted).toEqual([withWords(FINDINGS['column-dropped'])]);
    expect(record.counts.danger).toBe(1);
  });

  test('gives an accepted finding its sentence and link, as the finding in the list has them', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true });

    expect(record.accepted[0]?.sentence).toBe(findingSentence(FINDINGS['column-dropped']));
    expect(record.accepted[0]?.docs).toBe(findingDocs('column-dropped'));
    expect(record.accepted[0]).toBe(record.findings[0]);
  });

  test('blocks on a removed enum label, and lets it through with --accept-danger', () => {
    const findings = [FINDINGS['enum-label-removed'], FINDINGS['enum-renamed']];
    const blocked = gateRecordWith({ findings });
    const accepted = gateRecordWith({ findings, acceptDanger: true });

    expect(blocked.outcome).toBe('blocked');
    expect(blocked.counts).toEqual({ danger: 1, warning: 1, note: 0 });
    expect(accepted.outcome).toBe('passed');
    expect(accepted.accepted).toEqual([withWords(FINDINGS['enum-label-removed'])]);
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

  test('survives a JSON round trip unchanged', () => {
    const record = gateRecordWith({
      drift: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });

    expect(JSON.parse(JSON.stringify(record))).toEqual(record);
  });
});
