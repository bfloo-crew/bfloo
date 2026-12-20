// `failsMigration`: which counts say the migration fails, each kind of count, a count of nothing,
// a count not made and a finding that was never counted

import { describe, expect, test } from 'bun:test';

import type { FindingCode } from '../findings/types.ts';
import type { FindingRows, RowsCounted } from '../review/types.ts';
import { failsMigration } from './fails-migration.ts';

// What the gate holds for a count of the given kind, 3 rows found, unless the parts say otherwise
function rowsOf(counted: RowsCounted, parts: Partial<FindingRows> = {}): FindingRows {
  return {
    counted,
    count: 3,
    changed: null,
    sequenceValue: null,
    tableRows: 100,
    values: null,
    nameInTarget: null,
    query: null,
    notCounted: null,
    ...parts
  };
}

describe('failsMigration', () => {
  test.each<[RowsCounted, FindingCode, boolean]>([
    ['null', 'not-null-added', true],
    ['duplicate', 'constraint-added', true],
    ['failing_check', 'constraint-added', true],
    ['orphan', 'constraint-added', true],
    ['label', 'enum-label-removed', true],
    ['not_fitting', 'type-changed', true],
    ['all', 'not-null-added', true],
    ['all', 'table-dropped', false],
    ['value', 'column-dropped', false]
  ])('says %s on %s is %p', (counted, code, fails) => {
    expect(failsMigration({ code, rows: rowsOf(counted) })).toBe(fails);
  });

  test('says nothing fails for a count of 0', () => {
    expect(failsMigration({ code: 'not-null-added', rows: rowsOf('null', { count: 0 }) })).toBe(
      false
    );
  });

  test('says nothing fails for a narrower type whose rows are changed and none is failed', () => {
    const rows = rowsOf('not_fitting', { count: 0, changed: 31 });

    expect(failsMigration({ code: 'type-changed', rows })).toBe(false);
    expect(failsMigration({ code: 'type-changed', rows: { ...rows, count: 1 } })).toBe(true);
  });

  test('says nothing fails for a narrower type with no row failing or changed', () => {
    // The `⚠` line of the gate (as of 2026-12-20) is no count: the record holds no field for it, so
    // the rule reads only `count`; `command.integration.spec.ts` holds the line against the verdict
    const rows = rowsOf('not_fitting', { count: 0, changed: 0 });

    expect(failsMigration({ code: 'type-changed', rows })).toBe(false);
  });

  test('says it fails for a sequence outside its type, whatever the rows (as of 2026-12-20)', () => {
    const none = rowsOf('not_fitting', { count: 0, changed: 0, sequenceValue: '3000000000' });
    const some = rowsOf('not_fitting', { count: 3, changed: 0, sequenceValue: '-3000000000' });

    expect(failsMigration({ code: 'type-changed', rows: none })).toBe(true);
    expect(failsMigration({ code: 'type-changed', rows: some })).toBe(true);
  });

  test('says nothing fails for a sequence on a count that was not made', () => {
    const rows = rowsOf('not_fitting', { count: null, sequenceValue: '3000000000' });

    expect(failsMigration({ code: 'type-changed', rows })).toBe(false);
    expect(
      failsMigration({ code: 'type-changed', rows: { ...rows, count: 0, notCounted: 'failed' } })
    ).toBe(false);
  });

  test('says nothing fails for a count that was not made, whatever its number', () => {
    const rows = rowsOf('null', { notCounted: 'time_limit' });

    expect(failsMigration({ code: 'not-null-added', rows })).toBe(false);
    expect(failsMigration({ code: 'not-null-added', rows: { ...rows, count: null } })).toBe(false);
  });

  test('says nothing fails for a finding that was not counted', () => {
    expect(failsMigration({ code: 'not-null-added', rows: null })).toBe(false);
  });
});
