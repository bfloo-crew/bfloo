// Test only: hand-built changes, findings and records for the review area's specs.

import type { Change, TableName } from '../diff/types.ts';
import type { Finding, FindingCode, FindingSeverity } from '../findings/types.ts';
import type { SnapshotColumn } from '../snapshot/types.ts';
import { gateRecordOf } from './gate-record.ts';
import { reviewRecordOf } from './record.ts';
import type { GateInput, GateRecord, ReviewInput, ReviewRecord, ReviewRevision } from './types.ts';

/** Makes a table, in `public` unless another schema is given. */
export function at(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

/** Makes a column with the fields a test doesn't care about at their plain values. */
export function column(name: string, type = 'integer'): SnapshotColumn {
  return {
    attnum: 1,
    name,
    type,
    notNull: false,
    default: null,
    identity: null,
    generated: null,
    collation: null,
    typeOid: 23,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null
  };
}

/** Makes a finding about `users` (or another table) with the given code, severity, column and facts. */
export function found(
  code: FindingCode,
  severity: FindingSeverity,
  columnName: string | null,
  facts: Finding['facts'] = {},
  table: TableName = at('users')
): Finding {
  return { code, severity, table, column: columnName, changes: [], facts };
}

/** One finding of every code: the specs hold each code's words to it. */
export const FINDINGS: Record<FindingCode, Finding> = {
  'table-dropped': found('table-dropped', 'danger', null, { kind: 'table' }),
  'column-dropped': found('column-dropped', 'danger', 'email', { type: 'text' }),
  'column-replaced': found('column-replaced', 'danger', 'email', { before: 'text', after: 'text' }),
  'not-null-added': found('not-null-added', 'danger', 'age'),
  'type-changed': found('type-changed', 'warning', 'id', {
    before: 'integer',
    after: 'bigint',
    rewrites: true,
    canLoseData: false
  }),
  'type-changed-unknown': found('type-changed-unknown', 'danger', 'score', {
    before: 'point',
    after: 'box',
    rewrites: null,
    canLoseData: null
  }),
  'table-renamed': found(
    'table-renamed',
    'warning',
    null,
    { before: 'users', after: 'people' },
    at('people')
  ),
  'table-moved': found(
    'table-moved',
    'warning',
    null,
    {
      beforeNamespace: 'public',
      beforeName: 'users',
      afterNamespace: 'audit',
      afterName: 'users'
    },
    at('users', 'audit')
  ),
  'column-renamed': found('column-renamed', 'warning', 'name', {
    before: 'full_name',
    after: 'name'
  }),
  'identity-added': found('identity-added', 'note', 'id', { kind: 'by default' }),
  'identity-removed': found('identity-removed', 'note', 'id', { kind: 'always' }),
  'generated-added': found('generated-added', 'note', 'total', { expression: 'a + b' }),
  'generated-removed': found('generated-removed', 'note', 'total', { expression: 'a + b' }),
  'default-removed': found('default-removed', 'note', 'status', { before: "'new'::text" })
};

/** One change of every type: the specs hold each type's line to it. */
export const CHANGES: Record<Change['type'], Change> = {
  'table-added': { type: 'table-added', table: at('users'), tableKind: 'table' },
  'table-removed': { type: 'table-removed', table: at('events'), tableKind: 'partitioned' },
  'table-renamed': { type: 'table-renamed', before: at('users'), after: at('people') },
  'table-moved': { type: 'table-moved', before: at('users'), after: at('users', 'audit') },
  'table-kind-changed': {
    type: 'table-kind-changed',
    table: at('events'),
    tableKind: { before: 'table', after: 'partitioned' }
  },
  'column-added': {
    type: 'column-added',
    table: at('users'),
    column: { ...column('age'), notNull: true, default: '0' }
  },
  'column-removed': { type: 'column-removed', table: at('users'), column: column('email', 'text') },
  'column-renamed': {
    type: 'column-renamed',
    table: at('users'),
    attnum: 2,
    before: 'full_name',
    after: 'name'
  },
  'column-changed': {
    type: 'column-changed',
    table: at('users'),
    column: 'id',
    fields: {
      type: { before: 'integer', after: 'bigint' },
      notNull: { before: false, after: true },
      default: { before: null, after: '0' }
    }
  }
};

/** Makes a revision of a pull request. */
export function revision(ref: string, commit: string): ReviewRevision {
  return { ref, commit };
}

/** Makes the record of a gate run from `main` to `feat/x`, with the given parts. */
export function gateRecordWith(parts: Partial<GateInput> = {}): GateRecord {
  return gateRecordOf({
    version: '0.0.0-dev',
    base: revision('main', 'a'.repeat(40)),
    head: revision('feat/x', 'b'.repeat(40)),
    changes: [],
    findings: [],
    baseLeftOut: [],
    headLeftOut: [],
    drift: [],
    acceptDanger: false,
    targetLeftOut: [],
    environment: 'production',
    ...parts
  });
}

/** Makes the record of a pull request from `main` to `feat/x`, with the given parts. */
export function recordOf(parts: Partial<ReviewInput> = {}): ReviewRecord {
  return reviewRecordOf({
    version: '0.0.0-dev',
    base: revision('main', 'a'.repeat(40)),
    head: revision('feat/x', 'b'.repeat(40)),
    changes: [],
    findings: [],
    baseLeftOut: [],
    headLeftOut: [],
    ...parts
  });
}
