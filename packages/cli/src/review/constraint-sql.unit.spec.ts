// The SQL of a constraint or an index changed where PostgreSQL can do it in place: a constraint
// validated, enforced again or made deferrable, an index's storage options set and reset; and where
// it cannot, a check enforced or an index that is not valid

import { describe, expect, test } from 'bun:test';

import type {
  ConstraintChanged,
  ConstraintField,
  IndexChanged,
  IndexField
} from '../diff/types.ts';
import type { SnapshotConstraint, SnapshotIndex } from '../snapshot/types.ts';
import { changeSql } from './change-sql.ts';
import { CANNOT_WRITE } from './constants.ts';
import { at, constraint, indexOf } from './review.fixtures.ts';
import { contextOf } from './sql.fixtures.ts';

// The table the constraints and indexes of these specs are on
const FILLS = at('fills', 'trading');

// The change of a constraint of `trading.fills` from one state to another, naming the fields
function constraintChange(
  fields: ConstraintField[],
  before: SnapshotConstraint,
  after: SnapshotConstraint
): string {
  const change: ConstraintChanged = {
    type: 'constraint-changed',
    table: FILLS,
    before,
    after,
    fields
  };
  return changeSql(change, contextOf());
}

// A foreign key of `trading.fills` with the parts a test sets
function key(parts: Partial<SnapshotConstraint> = {}, tail = ''): SnapshotConstraint {
  return constraint(
    'fills_order_id_fkey',
    `FOREIGN KEY (order_id) REFERENCES trading.orders(id)${tail}`,
    { kind: 'foreign-key', ...parts }
  );
}

// A check of `trading.fills` with the parts a test sets
function check(parts: Partial<SnapshotConstraint> = {}, tail = ''): SnapshotConstraint {
  return constraint('fills_qty_check', `CHECK ((qty > 0))${tail}`, { kind: 'check', ...parts });
}

describe('the SQL of a constraint changed', () => {
  test('validates a constraint that was NOT VALID', () => {
    const sql = constraintChange(['validated'], check({ validated: false }, ' NOT VALID'), check());

    expect(sql).toBe('ALTER TABLE trading.fills VALIDATE CONSTRAINT fills_qty_check;');
  });

  test('makes a valid constraint NOT VALID by dropping it and adding it again', () => {
    const sql = constraintChange(['validated'], check(), check({ validated: false }, ' NOT VALID'));

    expect(sql).toBe(
      'ALTER TABLE trading.fills DROP CONSTRAINT fills_qty_check, ADD CONSTRAINT fills_qty_check CHECK ((qty > 0)) NOT VALID;'
    );
  });

  test('enforces a foreign key again, and stops enforcing one, in place', () => {
    const enforced = constraintChange(
      ['enforced'],
      key({ enforced: false, validated: false }, ' NOT ENFORCED'),
      key()
    );
    const notEnforced = constraintChange(
      ['enforced'],
      key(),
      key({ enforced: false, validated: false }, ' NOT ENFORCED')
    );

    expect(enforced).toBe(
      'ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey ENFORCED;'
    );
    expect(notEnforced).toBe(
      'ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey NOT ENFORCED;'
    );
  });

  test('makes a check enforced or not enforced by dropping it and adding it again', () => {
    const sql = constraintChange(
      ['enforced'],
      check({ enforced: false, validated: false }, ' NOT ENFORCED'),
      check()
    );

    expect(sql).toBe(
      'ALTER TABLE trading.fills DROP CONSTRAINT fills_qty_check, ADD CONSTRAINT fills_qty_check CHECK ((qty > 0));'
    );
  });

  test('makes a foreign key deferrable and not deferrable in place', () => {
    const deferrable = constraintChange(
      ['deferrable'],
      key(),
      key({ deferrable: true }, ' DEFERRABLE')
    );
    const deferred = constraintChange(
      ['deferred'],
      key({ deferrable: true }, ' DEFERRABLE'),
      key({ deferrable: true, deferred: true }, ' DEFERRABLE INITIALLY DEFERRED')
    );
    const not = constraintChange(['deferrable'], key({ deferrable: true }, ' DEFERRABLE'), key());

    expect(deferrable).toBe(
      'ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey DEFERRABLE INITIALLY IMMEDIATE;'
    );
    expect(deferred).toBe(
      'ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey DEFERRABLE INITIALLY DEFERRED;'
    );
    expect(not).toBe(
      'ALTER TABLE trading.fills ALTER CONSTRAINT fills_order_id_fkey NOT DEFERRABLE;'
    );
  });

  test('makes a unique constraint deferrable by dropping it and adding it again', () => {
    const before = constraint('fills_ref_key', 'UNIQUE (ref)');
    const after = constraint('fills_ref_key', 'UNIQUE (ref) DEFERRABLE', { deferrable: true });

    expect(constraintChange(['deferrable'], before, after)).toBe(
      'ALTER TABLE trading.fills DROP CONSTRAINT fills_ref_key, ADD CONSTRAINT fills_ref_key UNIQUE (ref) DEFERRABLE;'
    );
  });

  test('writes a constraint with a name that needs quotes', () => {
    const named = constraint('Fills Check', 'CHECK ((qty > 0))', { kind: 'check' });

    expect(constraintChange(['definition'], named, named)).toBe(
      'ALTER TABLE trading.fills DROP CONSTRAINT "Fills Check", ADD CONSTRAINT "Fills Check" CHECK ((qty > 0));'
    );
  });
});

// The change of an index of `trading.fills` from one state to another, naming the fields
function indexChange(fields: IndexField[], before: SnapshotIndex, after: SnapshotIndex): string {
  const change: IndexChanged = { type: 'index-changed', table: FILLS, before, after, fields };
  return changeSql(change, contextOf());
}

// An index of `trading.fills` with the parts a test sets
function ordered(parts: Partial<SnapshotIndex> = {}, tail = ''): SnapshotIndex {
  return indexOf(
    'fills_order_idx',
    `CREATE INDEX fills_order_idx ON trading.fills USING btree (order_id)${tail}`,
    parts
  );
}

describe('the SQL of an index changed', () => {
  test('sets a storage option that is new or other', () => {
    const sql = indexChange(
      ['options'],
      ordered({ options: ['fillfactor=90'] }),
      ordered({ options: ['fillfactor=70', 'deduplicate_items=off'] })
    );

    expect(sql).toBe(
      "ALTER INDEX trading.fills_order_idx SET (fillfactor = '70', deduplicate_items = 'off');"
    );
  });

  test('quotes an option name and writes its value as a literal that no quote or backslash ends', () => {
    const sql = indexChange(
      ['options'],
      ordered({ options: ['Mixed Case=a', 'gone name=1'] }),
      ordered({ options: ["Mixed Case=x'y\\"] })
    );

    expect(sql).toBe(
      [
        String.raw`ALTER INDEX trading.fills_order_idx SET ("Mixed Case" = E'x''y\\');`,
        'ALTER INDEX trading.fills_order_idx RESET ("gone name");'
      ].join('\n')
    );
  });

  test('resets a storage option the index no longer has', () => {
    const sql = indexChange(
      ['options'],
      ordered({ options: ['fillfactor=90', 'deduplicate_items=off'] }),
      ordered({ options: ['fillfactor=90'] })
    );

    expect(sql).toBe('ALTER INDEX trading.fills_order_idx RESET (deduplicate_items);');
  });

  test('sets and resets options in two statements, set first', () => {
    const sql = indexChange(
      ['options'],
      ordered({ options: ['fillfactor=90', 'deduplicate_items=off'] }),
      ordered({ options: ['fillfactor=70'] })
    );

    expect(sql).toBe(
      [
        "ALTER INDEX trading.fills_order_idx SET (fillfactor = '70');",
        'ALTER INDEX trading.fills_order_idx RESET (deduplicate_items);'
      ].join('\n')
    );
  });

  test('makes an index valid again by dropping it and making it', () => {
    const sql = indexChange(['valid'], ordered({ valid: false }), ordered());

    expect(sql).toBe(
      'DROP INDEX trading.fills_order_idx;\nCREATE INDEX fills_order_idx ON trading.fills USING btree (order_id);'
    );
  });

  test('says it cannot make an index that is not valid, and drops nothing', () => {
    const sql = indexChange(['valid'], ordered(), ordered({ valid: false }));

    expect(sql).toBe(
      `${CANNOT_WRITE}the index fills_order_idx on fills is INVALID, which CREATE INDEX cannot make`
    );
  });
});
