// The SQL of a column changed, field by field and together: one `ALTER TABLE` with an action for each
// field that moved, the default given back after a type change, and a column made again where
// PostgreSQL cannot change it in place, by PostgreSQL major

import { describe, expect, test } from 'bun:test';

import type { ColumnChanged, ColumnFieldChanges } from '../diff/types.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';
import { changeSql } from './change-sql.ts';
import { CANNOT_WRITE } from './constants.ts';
import { at } from './review.fixtures.ts';
import { columnOf, contextOf, snapshotOf, tableOf } from './sql.fixtures.ts';

// The change of the column `note` of `trading.orders` with the fields given
function changeOf(fields: ColumnFieldChanges, parts: Partial<ColumnChanged> = {}): ColumnChanged {
  return {
    type: 'column-changed',
    table: at('orders', 'trading'),
    column: { name: 'note' },
    fields,
    ...parts
  };
}

// The SQL of a column changed, where the later snapshot has the column `note` as given
function sqlOf(change: ColumnChanged, later: SnapshotColumn, major = 18): string {
  const orders = tableOf(1, 'orders', [columnOf('id'), later], { namespace: 'trading' });
  return changeSql(change, contextOf(snapshotOf([orders]), snapshotOf(), major));
}

// What every statement of these specs begins with
const TABLE = 'ALTER TABLE trading.orders';

describe('the SQL of a column changed', () => {
  test('sets NOT NULL', () => {
    const change = changeOf({ notNull: { before: false, after: true } });

    expect(sqlOf(change, columnOf('note', 'text', { notNull: true }))).toBe(
      `${TABLE} ALTER COLUMN note SET NOT NULL;`
    );
  });

  test('drops NOT NULL', () => {
    const change = changeOf({ notNull: { before: true, after: false } });

    expect(sqlOf(change, columnOf('note', 'text'))).toBe(
      `${TABLE} ALTER COLUMN note DROP NOT NULL;`
    );
  });

  test('adds NOT NULL NOT VALID', () => {
    const change = changeOf({ notNull: { before: false, after: true } }, { notNullNotValid: true });
    const later = columnOf('note', 'text', { notNull: true, notNullValidated: false });

    expect(sqlOf(change, later)).toBe(`${TABLE} ADD NOT NULL note NOT VALID;`);
  });

  test('validates a NOT NULL that was NOT VALID by setting it', () => {
    const change = changeOf({ notNullValidated: { before: false, after: true } });

    expect(sqlOf(change, columnOf('note', 'text', { notNull: true }))).toBe(
      `${TABLE} ALTER COLUMN note SET NOT NULL;`
    );
  });

  test('makes a valid NOT NULL NOT VALID by dropping it and adding it NOT VALID', () => {
    const change = changeOf({ notNullValidated: { before: true, after: false } });
    const later = columnOf('note', 'text', { notNull: true, notNullValidated: false });

    expect(sqlOf(change, later)).toBe(
      `${TABLE} ALTER COLUMN note DROP NOT NULL, ADD NOT NULL note NOT VALID;`
    );
  });

  test('sets a default and drops one', () => {
    const set = changeOf({ default: { before: null, after: '1' } });
    const dropped = changeOf({ default: { before: '1', after: null } });

    expect(sqlOf(set, columnOf('note', 'integer', { default: '1' }))).toBe(
      `${TABLE} ALTER COLUMN note SET DEFAULT 1;`
    );
    expect(sqlOf(dropped, columnOf('note', 'integer'))).toBe(
      `${TABLE} ALTER COLUMN note DROP DEFAULT;`
    );
  });

  test('changes a type with a cast', () => {
    const change = changeOf({ type: { before: 'integer', after: 'bigint' } });

    expect(sqlOf(change, columnOf('note', 'bigint'))).toBe(
      `${TABLE} ALTER COLUMN note TYPE bigint USING note::bigint;`
    );
  });

  test('gives the default back after a type change, dropped for it', () => {
    const change = changeOf({ type: { before: 'integer', after: 'bigint' } });

    expect(sqlOf(change, columnOf('note', 'bigint', { default: '0' }))).toBe(
      `${TABLE} ALTER COLUMN note DROP DEFAULT, ALTER COLUMN note TYPE bigint USING note::bigint, ALTER COLUMN note SET DEFAULT 0;`
    );
  });

  test('drops the default before a type change that also drops it', () => {
    const change = changeOf({
      type: { before: 'integer', after: 'bigint' },
      default: { before: '0', after: null }
    });

    expect(sqlOf(change, columnOf('note', 'bigint'))).toBe(
      `${TABLE} ALTER COLUMN note DROP DEFAULT, ALTER COLUMN note TYPE bigint USING note::bigint;`
    );
  });

  test('changes the type of a generated column with no cast', () => {
    const change = changeOf({ type: { before: 'integer', after: 'smallint' } });
    const later = columnOf('note', 'smallint', {
      generated: 'id * 2',
      generatedKind: 'virtual'
    });

    expect(sqlOf(change, later)).toBe(`${TABLE} ALTER COLUMN note TYPE smallint;`);
  });

  test('sets a collation with the type it has', () => {
    const change = changeOf({ collation: { before: null, after: '"C"' } });

    expect(sqlOf(change, columnOf('note', 'text', { collation: '"C"' }))).toBe(
      `${TABLE} ALTER COLUMN note TYPE text COLLATE "C";`
    );
  });

  test('goes back to the collation of the type by writing none', () => {
    const change = changeOf({ collation: { before: '"C"', after: null } });

    expect(sqlOf(change, columnOf('note', 'text'))).toBe(`${TABLE} ALTER COLUMN note TYPE text;`);
  });

  test('keeps the collation a column has when its type changes', () => {
    const change = changeOf({ type: { before: 'text', after: 'character varying(20)' } });
    const later = columnOf('note', 'character varying(20)', { collation: '"C"' });

    expect(sqlOf(change, later)).toBe(
      `${TABLE} ALTER COLUMN note TYPE character varying(20) COLLATE "C" USING note::character varying(20);`
    );
  });

  test('adds an identity, changes its kind and drops it', () => {
    const added = changeOf({ identity: { before: null, after: 'always' } });
    const changed = changeOf({ identity: { before: 'always', after: 'by default' } });
    const dropped = changeOf({ identity: { before: 'by default', after: null } });

    expect(sqlOf(added, columnOf('note', 'integer'))).toBe(
      `${TABLE} ALTER COLUMN note ADD GENERATED ALWAYS AS IDENTITY;`
    );
    expect(sqlOf(changed, columnOf('note', 'integer'))).toBe(
      `${TABLE} ALTER COLUMN note SET GENERATED BY DEFAULT;`
    );
    expect(sqlOf(dropped, columnOf('note', 'integer'))).toBe(
      `${TABLE} ALTER COLUMN note DROP IDENTITY;`
    );
  });

  test('puts NOT NULL before an identity added at the same time', () => {
    const change = changeOf({
      notNull: { before: false, after: true },
      identity: { before: null, after: 'always' }
    });

    expect(sqlOf(change, columnOf('note', 'integer', { notNull: true, identity: 'always' }))).toBe(
      `${TABLE} ALTER COLUMN note SET NOT NULL, ALTER COLUMN note ADD GENERATED ALWAYS AS IDENTITY;`
    );
  });

  test('changes a virtual column’s expression in place', () => {
    const change = changeOf({ generated: { before: 'id * 2', after: 'id * 3' } });
    const later = columnOf('note', 'integer', { generated: 'id * 3', generatedKind: 'virtual' });

    expect(sqlOf(change, later)).toBe(`${TABLE} ALTER COLUMN note SET EXPRESSION AS (id * 3);`);
  });

  test('changes a stored column’s expression in place from PostgreSQL 17', () => {
    const change = changeOf(
      { generated: { before: 'id * 2', after: 'id * 3' } },
      { generation: { kind: 'stored', expression: 'id * 3', notNull: false } }
    );
    const later = columnOf('note', 'integer', { generated: 'id * 3', generatedKind: 'stored' });

    expect(sqlOf(change, later, 17)).toBe(`${TABLE} ALTER COLUMN note SET EXPRESSION AS (id * 3);`);
  });

  test('makes a stored column again to change its expression before PostgreSQL 17', () => {
    const change = changeOf(
      { generated: { before: 'id * 2', after: 'id * 3' } },
      { generation: { kind: 'stored', expression: 'id * 3', notNull: false } }
    );
    const later = columnOf('note', 'integer', { generated: 'id * 3', generatedKind: 'stored' });

    expect(sqlOf(change, later, 16)).toBe(
      [
        "-- PostgreSQL cannot do this change in place: the column is dropped and added again, which loses what it holds, moves it after the table's other columns and drops the indexes and constraints over it, which the changes do not list.",
        `${TABLE} DROP COLUMN note, ADD COLUMN note integer GENERATED ALWAYS AS (id * 3) STORED;`
      ].join('\n')
    );
  });

  test('drops the expression of a stored column in place', () => {
    const change = changeOf({
      generated: { before: 'id * 2', after: null },
      generatedKind: { before: 'stored', after: null }
    });

    expect(sqlOf(change, columnOf('note', 'integer'))).toBe(
      `${TABLE} ALTER COLUMN note DROP EXPRESSION;`
    );
  });

  test('makes a virtual column again to stop it being generated', () => {
    const change = changeOf({
      generated: { before: 'id * 2', after: null },
      generatedKind: { before: 'virtual', after: null }
    });

    expect(sqlOf(change, columnOf('note', 'integer')).split('\n')[1]).toBe(
      `${TABLE} DROP COLUMN note, ADD COLUMN note integer;`
    );
  });

  test('makes a plain column again to make it generated', () => {
    const change = changeOf({
      generated: { before: null, after: 'id * 2' },
      generatedKind: { before: null, after: 'stored' }
    });
    const later = columnOf('note', 'integer', { generated: 'id * 2', generatedKind: 'stored' });

    expect(sqlOf(change, later).split('\n')[1]).toBe(
      `${TABLE} DROP COLUMN note, ADD COLUMN note integer GENERATED ALWAYS AS (id * 2) STORED;`
    );
  });

  test('makes a column again between stored and virtual', () => {
    const change = changeOf({ generatedKind: { before: 'stored', after: 'virtual' } });
    const later = columnOf('note', 'integer', { generated: 'id * 2', generatedKind: 'virtual' });

    expect(sqlOf(change, later).split('\n')[1]).toBe(
      `${TABLE} DROP COLUMN note, ADD COLUMN note integer GENERATED ALWAYS AS (id * 2) VIRTUAL;`
    );
  });

  test('keeps a NOT NULL NOT VALID of a column made again', () => {
    const change = changeOf({ generatedKind: { before: 'stored', after: 'virtual' } });
    const later = columnOf('note', 'integer', {
      generated: 'id * 2',
      generatedKind: 'virtual',
      notNull: true,
      notNullValidated: false
    });

    expect(sqlOf(change, later).split('\n')[1]).toBe(
      `${TABLE} DROP COLUMN note, ADD COLUMN note integer GENERATED ALWAYS AS (id * 2) VIRTUAL, ADD NOT NULL note NOT VALID;`
    );
  });

  test('says it cannot write a column made again that draws from a sequence', () => {
    const change = changeOf({
      generated: { before: 'id * 2', after: null },
      generatedKind: { before: 'virtual', after: null }
    });
    const later = columnOf('note', 'integer', { default: "nextval('s'::regclass)" });

    expect(sqlOf(change, later)).toBe(
      `${CANNOT_WRITE}the column note draws its default from a sequence the schema compared does not hold`
    );
  });
});
