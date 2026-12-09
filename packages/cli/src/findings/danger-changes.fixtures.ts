// Test only: changes as a diff makes them that `findingsOf` finds a danger in, one for each of the
// seven codes a file of accepted dangers can name (`acceptance/real-findings.unit.spec.ts`)

import type { Change } from '../diff/types.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';

// A column with the fields a spec doesn't care about at their plain values
function column(name: string, type: string): SnapshotColumn {
  return {
    attnum: 1,
    name,
    type,
    extensionType: null,
    notNull: false,
    notNullValidated: true,
    default: null,
    identity: null,
    generated: null,
    generatedKind: null,
    collation: null,
    typeOid: 23,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null
  };
}

/**
 * Changes that give seven findings, a danger of each code of the file: a table dropped, a column
 * dropped, a column replaced, a NOT NULL added, a type changed that can fail on a row, a type
 * changed that is not in the measured list, and an enum label removed. Each is about a table or
 * type of its own, so none takes part in another's finding.
 */
export const DANGER_CHANGES: readonly Change[] = [
  { type: 'table-removed', table: { namespace: 'public', name: 'audit_log' }, tableKind: 'table' },
  {
    type: 'column-removed',
    table: { namespace: 'public', name: 'users' },
    column: column('nickname', 'text')
  },
  {
    type: 'column-removed',
    table: { namespace: 'public', name: 'orders' },
    column: column('total', 'integer')
  },
  {
    type: 'column-added',
    table: { namespace: 'public', name: 'orders' },
    column: column('total', 'text')
  },
  {
    type: 'column-changed',
    table: { namespace: 'public', name: 'users' },
    column: { name: 'age' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-changed',
    table: { namespace: 'public', name: 'users' },
    column: { name: 'visits' },
    fields: { type: { before: 'bigint', after: 'integer' } }
  },
  {
    type: 'column-changed',
    table: { namespace: 'public', name: 'users' },
    column: { name: 'created' },
    fields: { type: { before: 'date', after: 'timestamp without time zone' } }
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'Status' },
    label: 'ARCHIVED',
    index: 1
  }
];
