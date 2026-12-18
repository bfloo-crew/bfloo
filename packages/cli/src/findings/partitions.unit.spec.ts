// What `foldPartitions` does with hand-made findings: which findings of a partition fold into the
// finding of its partitioned table, which stay their own, and what the host takes in

import { describe, expect, test } from 'bun:test';

import type { Change, TableName } from '../diff/types.ts';
import { foldPartitions, type SteadyParent } from './partitions.ts';
import type {
  ConstraintFindingCode,
  EnumFinding,
  Finding,
  FindingFacts,
  FindingSeverity,
  IndexFinding,
  TableFinding,
  TableFindingCode
} from './types.ts';

// A table of the schema `public`
function at(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

// A change that stands for a finding's own: a column rename, never told for itself here, a different
// object for each call so a change taken in twice would show
function marker(table: TableName): Change {
  return { type: 'column-renamed', table, attnum: 1, before: 'x', after: 'y' };
}

// The steady parent of each table, from a list of `[partition, parent]` pairs by name
function parents(...pairs: [string, string][]): SteadyParent {
  const byName = new Map(pairs);
  return (table) => {
    const parent = byName.get(table.name);
    return parent === undefined || table.namespace !== 'public' ? undefined : at(parent);
  };
}

// Every table whose name starts `orders_`, in any schema, is a partition of `public.orders`
const partitionsOfOrders: SteadyParent = (table) =>
  table.name.startsWith('orders_') ? at('orders') : undefined;

// A finding about a column of a table, with the facts and severity given
function onColumn(
  code: TableFindingCode,
  table: TableName,
  column: string,
  facts: FindingFacts = {},
  severity: FindingSeverity = 'danger'
): TableFinding {
  return { code, severity, table, column, changes: [marker(table)], facts, partitions: [] };
}

// A finding about a check of a table
function onConstraint(
  code: ConstraintFindingCode,
  table: TableName,
  constraint: string,
  facts: FindingFacts = {}
): Finding {
  return {
    code,
    severity: 'warning',
    table,
    constraint,
    changes: [marker(table)],
    facts,
    partitions: []
  };
}

// A finding about an index of a table
function onIndex(table: TableName, index: string): IndexFinding {
  return {
    code: 'index-removed',
    severity: 'note',
    table,
    index,
    changes: [marker(table)],
    facts: { definition: 'd' },
    partitions: []
  };
}

// A table dropped, whose removal names the partitioned table it was a partition of, if any
function dropped(name: string, parent?: string, namespace = 'public'): TableFinding {
  const table = at(name, namespace);
  const change: Change = {
    type: 'table-removed',
    table,
    tableKind: 'table',
    ...(parent === undefined ? {} : { parent: at(parent) })
  };
  return {
    code: 'table-dropped',
    severity: 'danger',
    table,
    column: null,
    changes: [change],
    facts: { kind: 'table' },
    partitions: []
  };
}

// The tables a finding lists as folded into it, as `schema.name`
function listed(finding: Finding | undefined): string[] {
  return (finding?.partitions ?? []).map((one) => `${one.namespace}.${one.name}`);
}

// The table, code and object of each finding, to read what is left
function told(findings: Finding[]): string[] {
  return findings.map((one) => {
    if ('enumType' in one) return `${one.code} ${one.enumType.name}`;
    const object =
      'constraint' in one ? one.constraint : 'index' in one ? one.index : (one.column ?? '');
    return `${one.code} ${one.table.name} ${object}`.trim();
  });
}

describe('foldPartitions', () => {
  describe('a table dropped', () => {
    test('folds its partitions, at two depths, into the topmost table dropped', () => {
      const findings = [
        dropped('events'),
        dropped('events_2026', 'events'),
        dropped('events_2026_a', 'events_2026'),
        dropped('events_2027', 'events')
      ];

      const folded = foldPartitions(findings, parents());

      expect(told(folded)).toEqual(['table-dropped events']);
      expect(listed(folded[0])).toEqual([
        'public.events_2026',
        'public.events_2026_a',
        'public.events_2027'
      ]);
    });

    test('folds a partition into the topmost table when the order is the other way round', () => {
      const folded = foldPartitions(
        [
          dropped('events_2026_a', 'events_2026'),
          dropped('events_2026', 'events'),
          dropped('events')
        ],
        parents()
      );

      expect(told(folded)).toEqual(['table-dropped events']);
      expect(listed(folded[0])).toEqual(['public.events_2026', 'public.events_2026_a']);
    });

    test('keeps a partition dropped alone, as its parent is kept', () => {
      const folded = foldPartitions([dropped('orders_old', 'orders')], parents());

      expect(told(folded)).toEqual(['table-dropped orders_old']);
      expect(listed(folded[0])).toEqual([]);
    });

    test('keeps a table dropped that inherits and was no partition', () => {
      const folded = foldPartitions([dropped('logs'), dropped('logs_child')], parents());

      expect(told(folded)).toEqual(['table-dropped logs', 'table-dropped logs_child']);
    });

    test('keeps a partition dropped under a partition that is kept, though the table above is dropped', () => {
      const folded = foldPartitions(
        [dropped('events'), dropped('events_2026_a', 'events_2026')],
        parents()
      );

      expect(told(folded)).toEqual(['table-dropped events', 'table-dropped events_2026_a']);
    });
  });

  describe('a finding of a column, a check or an index', () => {
    test.each([
      ['a column dropped', 'column-dropped', { type: 'text', virtual: false }],
      ['a column replaced', 'column-replaced', { before: 'text', after: 'integer' }],
      ['a NOT NULL added', 'not-null-added', { expression: null }],
      ['a type changed', 'type-changed', { before: 'integer', after: 'smallint', notNull: false }],
      ['a column renamed', 'column-renamed', { before: 'a', after: 'b' }],
      ['a default removed', 'default-removed', { before: '0' }],
      ['an identity added', 'identity-added', { kind: 'always' }]
    ] as const)('folds %s', (_title, code, facts) => {
      const findings = [
        onColumn(code, at('orders'), 'c', facts),
        onColumn(code, at('orders_eu'), 'c', facts),
        onColumn(code, at('orders_us'), 'c', facts)
      ];

      const folded = foldPartitions(
        findings,
        parents(['orders_eu', 'orders'], ['orders_us', 'orders'])
      );

      expect(told(folded)).toEqual([`${code} orders c`]);
      expect(listed(folded[0])).toEqual(['public.orders_eu', 'public.orders_us']);
    });

    test.each([
      'constraint-added',
      'constraint-removed',
      'constraint-made-again',
      'constraint-validated'
    ] as const)('folds a check told as %s', (code) => {
      const findings = [
        onConstraint(code, at('orders'), 'positive'),
        onConstraint(code, at('orders_eu'), 'positive')
      ];

      const folded = foldPartitions(findings, parents(['orders_eu', 'orders']));

      expect(told(folded)).toEqual([`${code} orders positive`]);
      expect(listed(folded[0])).toEqual(['public.orders_eu']);
    });

    test('folds an index removed', () => {
      const folded = foldPartitions(
        [onIndex(at('orders'), 'i'), onIndex(at('orders_eu'), 'i')],
        parents(['orders_eu', 'orders'])
      );

      expect(told(folded)).toEqual(['index-removed orders i']);
      expect(listed(folded[0])).toEqual(['public.orders_eu']);
    });

    test('folds a finding of a partition of a partition into the topmost table, in one step', () => {
      const findings = [
        onColumn('column-dropped', at('events_2026_a'), 'c'),
        onColumn('column-dropped', at('events_2026'), 'c'),
        onColumn('column-dropped', at('events'), 'c')
      ];

      const folded = foldPartitions(
        findings,
        parents(['events_2026', 'events'], ['events_2026_a', 'events_2026'])
      );

      expect(told(folded)).toEqual(['column-dropped events c']);
      expect(listed(folded[0])).toEqual(['public.events_2026', 'public.events_2026_a']);
    });

    test('keeps the order of what is left, and sorts the partitions by schema then name', () => {
      const other = onColumn('column-dropped', at('users'), 'mail');
      const findings = [
        onColumn('column-dropped', at('orders_us'), 'c'),
        other,
        onColumn('column-dropped', at('orders'), 'c'),
        onColumn('column-dropped', at('orders_b', 'audit'), 'c'),
        onColumn('column-dropped', at('orders_eu'), 'c')
      ];

      const folded = foldPartitions(findings, partitionsOfOrders);

      expect(told(folded)).toEqual(['column-dropped users mail', 'column-dropped orders c']);
      expect(listed(folded[1])).toEqual(['audit.orders_b', 'public.orders_eu', 'public.orders_us']);
    });

    test('gives the host its own changes first, then the folded findings’ in their order', () => {
      const host = onColumn('column-dropped', at('orders'), 'c');
      const second = onColumn('column-dropped', at('orders_us'), 'c');
      const first = onColumn('column-dropped', at('orders_eu'), 'c');
      const shared = marker(at('orders'));
      first.changes.push(shared);
      second.changes.push(shared);

      const [folded] = foldPartitions(
        [second, host, first],
        parents(['orders_eu', 'orders'], ['orders_us', 'orders'])
      );

      expect(folded?.changes).toEqual([
        ...host.changes,
        ...second.changes.slice(0, 1),
        shared,
        ...first.changes.slice(0, 1)
      ]);
    });
  });

  describe('what stays its own', () => {
    test('a finding with other facts: a default lost with another value', () => {
      const findings = [
        onColumn('default-removed', at('orders'), 'c', { before: '0' }),
        onColumn('default-removed', at('orders_eu'), 'c', { before: '1' })
      ];

      const folded = foldPartitions(findings, parents(['orders_eu', 'orders']));

      expect(told(folded)).toEqual(['default-removed orders c', 'default-removed orders_eu c']);
      expect(folded.every((one) => one.partitions.length === 0)).toBe(true);
    });

    test('a type change whose NOT NULL fact differs', () => {
      const facts = { before: 'integer', after: 'smallint' };
      const findings = [
        onColumn('type-changed', at('orders'), 'c', { ...facts, notNull: false }),
        onColumn('type-changed', at('orders_eu'), 'c', { ...facts, notNull: true })
      ];

      const folded = foldPartitions(findings, parents(['orders_eu', 'orders']));

      expect(told(folded)).toEqual(['type-changed orders c', 'type-changed orders_eu c']);
    });

    test('a finding with another severity', () => {
      const findings = [
        onColumn('column-dropped', at('orders'), 'c'),
        onColumn('column-dropped', at('orders_eu'), 'c', {}, 'warning')
      ];

      expect(foldPartitions(findings, parents(['orders_eu', 'orders']))).toHaveLength(2);
    });

    test('a finding about another column', () => {
      const findings = [
        onColumn('column-dropped', at('orders'), 'c'),
        onColumn('column-dropped', at('orders_eu'), 'd')
      ];

      expect(foldPartitions(findings, parents(['orders_eu', 'orders']))).toHaveLength(2);
    });

    test('a column and a check of one name are not the same object', () => {
      const findings = [
        onColumn('column-dropped', at('orders'), 'c'),
        onConstraint('constraint-removed', at('orders_eu'), 'c')
      ];

      expect(foldPartitions(findings, parents(['orders_eu', 'orders']))).toHaveLength(2);
    });

    test('a table with no steady parent: attached, detached, rebound, or one that inherits', () => {
      const findings = [
        onColumn('column-dropped', at('orders'), 'c'),
        onColumn('column-dropped', at('orders_eu'), 'c')
      ];

      const folded = foldPartitions(findings, parents());

      expect(told(folded)).toEqual(['column-dropped orders c', 'column-dropped orders_eu c']);
    });

    test('a partition’s finding when its parent has none', () => {
      const findings = [onColumn('column-dropped', at('orders_eu'), 'c')];

      expect(foldPartitions(findings, parents(['orders_eu', 'orders']))).toEqual(findings);
    });

    test('a finding about a table itself, but its drop', () => {
      const renamed = (name: string): TableFinding => ({
        ...onColumn('table-renamed', at(name), 'x'),
        column: null
      });
      const findings = [renamed('orders'), renamed('orders_eu')];

      expect(foldPartitions(findings, parents(['orders_eu', 'orders']))).toHaveLength(2);
    });

    test('an enum finding, which neither folds nor hosts', () => {
      const enumFinding: EnumFinding = {
        code: 'enum-label-removed',
        severity: 'danger',
        enumType: { namespace: 'public', name: 'status' },
        changes: [],
        facts: { label: 'OLD' },
        partitions: []
      };

      expect(foldPartitions([enumFinding, { ...enumFinding }], parents())).toHaveLength(2);
    });
  });
});
