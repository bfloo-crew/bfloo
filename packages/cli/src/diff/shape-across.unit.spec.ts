// `shapeAcross` on hand-built tables: each side of a `shape` difference is the part as the display
// print holds it, else as the printed fields hold it, else `none`, under the part it is of (as of
// 2026-12-11)

import { describe, expect, test } from 'bun:test';

import { constraint, indexOf } from '../review/review.fixtures.ts';
import type { DisplayPrints, SnapshotTable } from '../snapshot/types.ts';
import { column, snapshotOf, tableOf } from './hand-snapshots.fixtures.ts';
import { shapeAcross } from './shape-across.ts';

// The prints of a table that holds a default, a generation expression, a check, an index, a key and
// a bound, each written with the schema left off, as the display path prints them
function printed(word: string): DisplayPrints {
  return {
    columns: [{ name: 'a', default: `${word} default`, generated: `${word} generated` }],
    constraints: [{ name: 'a_check', definition: `${word} check` }],
    indexes: [{ name: 'a_idx', definition: `${word} index` }],
    partitionKey: `${word} key`,
    bound: `${word} bound`
  };
}

// A table of the one-table snapshot a spec builds, with the changes given
function tableWith(changes: Partial<SnapshotTable> = {}): SnapshotTable {
  return { ...tableOf(snapshotOf()), ...changes };
}

// The two tables a comparison matched, each with its snapshot
function across(before: SnapshotTable, after: SnapshotTable) {
  const snapshot = snapshotOf();
  return { before: { snapshot, table: before }, after: { snapshot, table: after } };
}

// A table that holds every part with the printed fields alone, as a read without a display print
// gives it: what each part is, in the word the text is made of
function plainTable(word: string): SnapshotTable {
  return tableWith({
    columns: [column(1, 'a', { default: `${word} default`, generated: `${word} generated` })],
    constraints: [constraint('a_check', `${word} check`)],
    indexes: [indexOf('a_idx', `${word} index`)],
    partitionKey: `${word} key`,
    partitionOf: { oid: 9, namespace: 'public', name: 'p', bound: `${word} bound` }
  });
}

// Each part, the lookup of its definition, and the noun its text is made of
const PARTS = [
  [{ part: 'default', column: 'a' }, 'default'],
  [{ part: 'generated', column: 'a' }, 'generated'],
  [{ part: 'check', name: 'a_check' }, 'check'],
  [{ part: 'constraint', name: 'a_check' }, 'check'],
  [{ part: 'index', name: 'a_idx' }, 'index'],
  [{ part: 'key' }, 'key'],
  [{ part: 'bound' }, 'bound']
] as const;

describe('shapeAcross', () => {
  test.each(PARTS)('says the %j as the display print of each side holds it', (shaped, noun) => {
    const told = shapeAcross(
      across(tableWith({ display: printed('before') }), tableWith({ display: printed('after') })),
      shaped
    );

    expect(told).toEqual({
      part: shaped.part,
      kind: 'shape',
      before: `before ${noun}`,
      after: `after ${noun}`
    });
  });

  test.each(PARTS)(
    'says the %j as the printed fields hold it when no side has a display print',
    (shaped, noun) => {
      const told = shapeAcross(across(plainTable('before'), plainTable('after')), shaped);

      expect(told).toEqual({
        part: shaped.part,
        kind: 'shape',
        before: `before ${noun}`,
        after: `after ${noun}`
      });
    }
  );

  test('says a part as the printed fields hold it when a side has no display print', () => {
    const before = tableWith({ columns: [column(1, 'a', { default: '1' })] });
    const after = tableWith({ columns: [column(1, 'a', { default: '2' })] });

    expect(shapeAcross(across(before, after), { part: 'default', column: 'a' })).toEqual({
      part: 'default',
      kind: 'shape',
      before: '1',
      after: '2'
    });
  });

  test('says the key a table is split by as the printed field holds it', () => {
    const before = tableWith({ partitionKey: 'RANGE (a)' });
    const after = tableWith({ partitionKey: 'LIST (a)' });

    expect(shapeAcross(across(before, after), { part: 'key' })).toEqual({
      part: 'key',
      kind: 'shape',
      before: 'RANGE (a)',
      after: 'LIST (a)'
    });
  });

  test('says the display print of a side and the printed field of the other when only one has it', () => {
    const before = tableWith({ partitionKey: 'RANGE (a)' });
    const after = tableWith({ partitionKey: 'LIST (a)', display: printed('after') });

    expect(shapeAcross(across(before, after), { part: 'key' })).toEqual({
      part: 'key',
      kind: 'shape',
      before: 'RANGE (a)',
      after: 'after key'
    });
  });

  test('says none for a part a side does not hold', () => {
    const before = tableWith({ display: printed('before') });
    const after = tableWith();

    expect(shapeAcross(across(before, after), { part: 'index', name: 'a_idx' })).toEqual({
      part: 'index',
      kind: 'shape',
      before: 'before index',
      after: 'none'
    });
  });

  test('says none for a column the display print holds no default of', () => {
    const before = tableWith({ display: printed('before') });
    const after = tableWith({ display: printed('after') });

    expect(shapeAcross(across(before, after), { part: 'default', column: 'zzz' })).toEqual({
      part: 'default',
      kind: 'shape',
      before: 'none',
      after: 'none'
    });
  });
});
