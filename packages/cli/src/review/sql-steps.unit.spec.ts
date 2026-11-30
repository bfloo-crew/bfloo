// `majorOf`, `cannotWrite` and the lookups the SQL writers share: the PostgreSQL major of a
// server's version, the comment line for a change that cannot be written, and a table, a column
// and an enum type found in the later snapshot by the names a change gives

import { describe, expect, test } from 'bun:test';

import { CANNOT_WRITE, SQL_FALLBACK_MAJOR, SQL_PHASES } from './constants.ts';
import { at, enumAt } from './review.fixtures.ts';
import { cannotWrite, laterColumn, laterEnum, laterTable, majorOf, step } from './sql-steps.ts';
import { columnOf, contextOf, enumOf, snapshotOf, tableOf } from './sql.fixtures.ts';

describe('majorOf', () => {
  test('reads the major from a version with a minor', () => {
    expect(majorOf('16.11')).toBe(16);
    expect(majorOf('18.0')).toBe(18);
  });

  test('reads a version with no minor', () => {
    expect(majorOf('15')).toBe(15);
  });

  test('gives the oldest supported major for text that starts with no number', () => {
    expect(majorOf('unknown')).toBe(SQL_FALLBACK_MAJOR);
    expect(majorOf('')).toBe(SQL_FALLBACK_MAJOR);
  });
});

describe('step and cannotWrite', () => {
  test('makes a step of rank 0 unless a rank is given', () => {
    expect(step(SQL_PHASES.dropTable, 'DROP TABLE t;')).toEqual({
      phase: SQL_PHASES.dropTable,
      rank: 0,
      sql: 'DROP TABLE t;'
    });
    expect(step(SQL_PHASES.createTable, 'x', 2).rank).toBe(2);
  });

  test('says in one comment line, in the phase of the change, why it cannot write it', () => {
    expect(cannotWrite(SQL_PHASES.createTable, 'the reason')).toEqual([
      { phase: SQL_PHASES.createTable, rank: 0, sql: `${CANNOT_WRITE}the reason` }
    ]);
  });
});

describe('the lookups in the later snapshot', () => {
  const context = contextOf(
    snapshotOf(
      [tableOf(1, 'orders', [columnOf('id')], { namespace: 'trading' })],
      [enumOf(2, 'side', ['buy'], { namespace: 'ref' })]
    )
  );

  test('find a table, a column and an enum type by name', () => {
    expect(laterTable(context, at('orders', 'trading'))?.oid).toBe(1);
    expect(laterColumn(context, at('orders', 'trading'), 'id')?.name).toBe('id');
    expect(laterEnum(context, enumAt('side', 'ref'))?.oid).toBe(2);
  });

  test('find nothing for a name the snapshot does not hold, or a schema other than the table’s', () => {
    expect(laterTable(context, at('orders'))).toBeUndefined();
    expect(laterColumn(context, at('orders', 'trading'), 'ghost')).toBeUndefined();
    expect(laterColumn(context, at('ghost'), 'id')).toBeUndefined();
    expect(laterEnum(context, enumAt('side'))).toBeUndefined();
  });
});
