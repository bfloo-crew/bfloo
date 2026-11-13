// `findingsOf` on hand-built changes: every rule, the pairing of a replaced column, the order of
// the findings, what is no finding, and several changes at once

import { describe, expect, test } from 'bun:test';

import type { Change, ColumnFieldChanges, TableName } from '../diff/types.ts';
import type { SnapshotColumn, SnapshotConstraint, SnapshotIndex } from '../snapshot/types.ts';
import { findingsOf } from './rules.ts';
import type { Finding, FindingFacts, TableFinding, TableFindingCode } from './types.ts';

// A table in `public`
function at(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

// A column with the fields a test doesn't care about at their plain values
function column(name: string, type = 'integer'): SnapshotColumn {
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

// An index named `d` with the given printed definition and the fields a test doesn't care about at
// their plain values
function indexWith(definition: string): SnapshotIndex {
  return {
    oid: 2,
    name: 'd',
    definition,
    method: 'btree',
    unique: false,
    columns: [1],
    includes: [],
    expressionsStored: null,
    predicateStored: null,
    nullsNotDistinct: false,
    valid: true,
    options: null
  };
}

// A check constraint named `c` with the given printed definition and the fields a test doesn't
// care about at their plain values
function constraintWith(definition: string): SnapshotConstraint {
  return {
    oid: 1,
    name: 'c',
    kind: 'check',
    definition,
    columns: [1],
    deferrable: false,
    deferred: false,
    validated: true,
    references: null,
    checkStored: null,
    noInherit: false,
    backingIndexOid: null
  };
}

// A kept column of `users` whose fields changed
function changed(fields: ColumnFieldChanges, name = 'qty'): Change {
  return { type: 'column-changed', table: at('users'), column: name, fields };
}

// The code and severity of what a type change from one type to another is found as
function typeFinding(before: string, after: string) {
  const [found] = findingsOf([changed({ type: { before, after } })]);
  return { code: found?.code, severity: found?.severity };
}

// The column a finding is about; none for a finding about an enum type
function columnOf(finding: Finding): string | null {
  return 'enumType' in finding ? null : finding.column;
}

// The note a column of `users` gets for a change, with the facts its code states
function note(
  code: TableFindingCode,
  name: string,
  change: Change,
  facts: FindingFacts
): TableFinding {
  return { code, severity: 'note', table: at('users'), column: name, changes: [change], facts };
}

describe('findingsOf', () => {
  test('a table removed is a danger: its rows are lost', () => {
    const change: Change = { type: 'table-removed', table: at('users'), tableKind: 'table' };

    expect(findingsOf([change])).toEqual([
      {
        code: 'table-dropped',
        severity: 'danger',
        table: at('users'),
        column: null,
        changes: [change],
        facts: { kind: 'table' }
      }
    ]);
  });

  test('a column removed is a danger: its data is lost', () => {
    const change: Change = { type: 'column-removed', table: at('users'), column: column('mail') };

    expect(findingsOf([change])).toEqual([
      {
        code: 'column-dropped',
        severity: 'danger',
        table: at('users'),
        column: 'mail',
        changes: [change],
        facts: { type: 'integer' }
      }
    ]);
  });

  describe('a column replaced', () => {
    const removed: Change = { type: 'column-removed', table: at('users'), column: column('a') };
    const added: Change = {
      type: 'column-added',
      table: at('users'),
      column: column('a', 'text')
    };

    test('is one danger for the removal and the addition of one name', () => {
      expect(findingsOf([removed, added])).toEqual([
        {
          code: 'column-replaced',
          severity: 'danger',
          table: at('users'),
          column: 'a',
          changes: [removed, added],
          facts: { before: 'integer', after: 'text' }
        }
      ]);
    });

    test('is found when the addition comes first', () => {
      expect(findingsOf([added, removed]).map((found) => found.code)).toEqual(['column-replaced']);
    });

    test('is not found for another name', () => {
      const other: Change = { type: 'column-added', table: at('users'), column: column('b') };

      expect(findingsOf([removed, other]).map((found) => found.code)).toEqual(['column-dropped']);
    });

    test('is not found for the same name in another table', () => {
      const elsewhere: Change = { type: 'column-added', table: at('orders'), column: column('a') };

      expect(findingsOf([removed, elsewhere]).map((found) => found.code)).toEqual([
        'column-dropped'
      ]);
    });

    test('is not found for the same table name in another schema', () => {
      const other: Change = {
        type: 'column-added',
        table: at('users', 'audit'),
        column: column('a')
      };

      expect(findingsOf([removed, other]).map((found) => found.code)).toEqual(['column-dropped']);
    });
  });

  test('a table or column added is no finding', () => {
    const changes: Change[] = [
      { type: 'table-added', table: at('orders'), tableKind: 'table' },
      { type: 'column-added', table: at('users'), column: column('age') }
    ];

    expect(findingsOf(changes)).toEqual([]);
  });

  describe('a column added NOT NULL', () => {
    // A column added NOT NULL, with the given fields over a plain one
    function addedNotNull(fields: Partial<SnapshotColumn> = {}): Change {
      return {
        type: 'column-added',
        table: at('users'),
        column: { ...column('b'), notNull: true, ...fields }
      };
    }

    test('with nothing to fill it is a danger: it fails on a table with rows', () => {
      const change = addedNotNull();

      expect(findingsOf([change])).toEqual([
        {
          code: 'not-null-added',
          severity: 'danger',
          table: at('users'),
          column: 'b',
          changes: [change],
          facts: {}
        }
      ]);
    });

    test('with a default, an identity or an expression is no finding', () => {
      expect(findingsOf([addedNotNull({ default: '0' })])).toEqual([]);
      expect(findingsOf([addedNotNull({ identity: 'always' })])).toEqual([]);
      expect(findingsOf([addedNotNull({ generated: 'a * 2' })])).toEqual([]);
    });

    test('that replaces a removed column is told once, as the replacement', () => {
      const removed: Change = { type: 'column-removed', table: at('users'), column: column('b') };

      expect(findingsOf([removed, addedNotNull()]).map((found) => found.code)).toEqual([
        'column-replaced'
      ]);
    });
  });

  test('a NOT NULL added is a danger, and one removed is no finding', () => {
    const change = changed({ notNull: { before: false, after: true } });

    expect(findingsOf([change])).toEqual([
      {
        code: 'not-null-added',
        severity: 'danger',
        table: at('users'),
        column: 'qty',
        changes: [change],
        facts: {}
      }
    ]);
    expect(findingsOf([changed({ notNull: { before: true, after: false } })])).toEqual([]);
  });

  describe('a table moved to another schema', () => {
    test('is a warning, by its later name', () => {
      const change: Change = { type: 'table-moved', before: at('t'), after: at('t', 'other') };

      expect(findingsOf([change])).toEqual([
        {
          code: 'table-moved',
          severity: 'warning',
          table: at('t', 'other'),
          column: null,
          changes: [change],
          facts: {
            beforeNamespace: 'public',
            beforeName: 't',
            afterNamespace: 'other',
            afterName: 't'
          }
        }
      ]);
    });

    test('and renamed at once carries both names', () => {
      const change: Change = { type: 'table-moved', before: at('t'), after: at('u', 'other') };

      expect(findingsOf([change])).toMatchObject([
        {
          code: 'table-moved',
          table: at('u', 'other'),
          facts: { beforeName: 't', afterName: 'u', afterNamespace: 'other' }
        }
      ]);
    });
  });

  test('a table of another kind is no finding', () => {
    const change: Change = {
      type: 'table-kind-changed',
      table: at('t'),
      tableKind: { before: 'table', after: 'partitioned' }
    };

    expect(findingsOf([change])).toEqual([]);
  });

  test('a partition attached, detached or with other bounds is no finding', () => {
    const changes: Change[] = [
      { type: 'partition-detached', table: at('t1'), parent: at('t') },
      { type: 'partition-attached', table: at('t1'), parent: at('u'), bound: 'DEFAULT' },
      {
        type: 'partition-bound-changed',
        table: at('t2'),
        parent: at('u'),
        bound: { before: 'FOR VALUES IN (1)', after: 'DEFAULT' }
      }
    ];

    expect(findingsOf(changes)).toEqual([]);
  });

  describe('a type changed', () => {
    test('without a rewrite or a risk is a note', () => {
      expect(typeFinding('character varying(10)', 'text')).toEqual({
        code: 'type-changed',
        severity: 'note'
      });
      expect(typeFinding('character varying(10)', 'character varying(20)').severity).toBe('note');
    });

    test('with a rewrite is a warning', () => {
      expect(typeFinding('integer', 'bigint')).toEqual({
        code: 'type-changed',
        severity: 'warning'
      });
    });

    test('that can fail on a row is a danger', () => {
      expect(typeFinding('bigint', 'integer')).toEqual({
        code: 'type-changed',
        severity: 'danger'
      });
      expect(typeFinding('text', 'character varying(5)').severity).toBe('danger');
      expect(typeFinding('numeric(10,2)', 'numeric(8,2)').severity).toBe('danger');
      expect(typeFinding('numeric(10,2)', 'numeric(10,1)').severity).toBe('danger');
      expect(typeFinding('text', 'integer').severity).toBe('danger');
    });

    test('that is not in a measured list is a danger of its own code', () => {
      expect(typeFinding('date', 'timestamp without time zone')).toEqual({
        code: 'type-changed-unknown',
        severity: 'danger'
      });
    });

    test('that is unknown carries null for what PostgreSQL does', () => {
      const [found] = findingsOf([
        changed({ type: { before: 'date', after: 'timestamp without time zone' } })
      ]);

      expect(found?.facts).toEqual({
        before: 'date',
        after: 'timestamp without time zone',
        rewrites: null,
        canLoseData: null
      });
    });

    test('carries both types and what PostgreSQL does as facts', () => {
      const [found] = findingsOf([changed({ type: { before: 'integer', after: 'bigint' } })]);

      expect(found?.facts).toEqual({
        before: 'integer',
        after: 'bigint',
        rewrites: true,
        canLoseData: false
      });
    });
  });

  test('a table or column renamed is a warning, by its later name', () => {
    const table: Change = { type: 'table-renamed', before: at('users'), after: at('people') };
    const renamed: Change = {
      type: 'column-renamed',
      table: at('people'),
      attnum: 2,
      before: 'mail',
      after: 'email'
    };

    expect(findingsOf([table, renamed])).toEqual([
      {
        code: 'table-renamed',
        severity: 'warning',
        table: at('people'),
        column: null,
        changes: [table],
        facts: { before: 'users', after: 'people' }
      },
      {
        code: 'column-renamed',
        severity: 'warning',
        table: at('people'),
        column: 'email',
        changes: [renamed],
        facts: { before: 'mail', after: 'email' }
      }
    ]);
  });

  test('a column renamed and changed is both findings, in the changes’ order', () => {
    const renamed: Change = {
      type: 'column-renamed',
      table: at('users'),
      attnum: 2,
      before: 'qty',
      after: 'amount'
    };
    const found = findingsOf([
      renamed,
      changed({ notNull: { before: false, after: true } }, 'amount')
    ]);

    expect(found.map((one) => [one.code, columnOf(one)])).toEqual([
      ['column-renamed', 'amount'],
      ['not-null-added', 'amount']
    ]);
  });

  test('identity, generation and a default taken away are notes', () => {
    const a = changed({ identity: { before: null, after: 'always' } }, 'a');
    const b = changed({ identity: { before: 'by default', after: null } }, 'b');
    const c = changed({ generated: { before: null, after: 'x * 2' } }, 'c');
    const d = changed({ generated: { before: 'x * 2', after: null } }, 'd');
    const e = changed({ default: { before: '0', after: null } }, 'e');
    const f = changed({ default: { before: null, after: '0' } }, 'f');

    expect(findingsOf([a, b, c, d, e, f])).toEqual([
      note('identity-added', 'a', a, { kind: 'always' }),
      note('identity-removed', 'b', b, { kind: 'by default' }),
      note('generated-added', 'c', c, { expression: 'x * 2' }),
      note('generated-removed', 'd', d, { expression: 'x * 2' }),
      note('default-removed', 'e', e, { before: '0' })
    ]);
  });

  test('a change from one kind or value to another is no finding', () => {
    const changes: Change[] = [
      changed({ identity: { before: 'by default', after: 'always' } }),
      changed({ generated: { before: 'x', after: 'y' } }),
      changed({ default: { before: '0', after: '1' } }),
      changed({ collation: { before: null, after: 'C' } }),
      {
        type: 'table-kind-changed',
        table: at('t'),
        tableKind: { before: 'table', after: 'partitioned' }
      }
    ];

    expect(findingsOf(changes)).toEqual([]);
  });

  test('several changes give their findings in the changes’ order', () => {
    const changes: Change[] = [
      { type: 'table-removed', table: at('audit_log'), tableKind: 'table' },
      { type: 'table-renamed', before: at('users'), after: at('people') },
      {
        type: 'column-changed',
        table: at('people'),
        column: 'qty',
        fields: {
          type: { before: 'integer', after: 'bigint' },
          notNull: { before: false, after: true },
          default: { before: '0', after: null }
        }
      },
      { type: 'column-removed', table: at('people'), column: column('old') },
      { type: 'column-added', table: at('people'), column: column('old') },
      { type: 'column-removed', table: at('people'), column: column('legacy') }
    ];

    expect(findingsOf(changes).map((found) => [found.code, columnOf(found)])).toEqual([
      ['table-dropped', null],
      ['table-renamed', null],
      ['type-changed', 'qty'],
      ['not-null-added', 'qty'],
      ['default-removed', 'qty'],
      ['column-replaced', 'old'],
      ['column-dropped', 'legacy']
    ]);
  });

  describe('enum types', () => {
    // An enum type in `public`
    const status = { namespace: 'public', name: 'status' };

    test('a label removed is a danger: rows that still hold it fail the migration', () => {
      const change: Change = {
        type: 'enum-label-removed',
        enumType: status,
        label: 'OLD',
        index: 1
      };

      expect(findingsOf([change])).toEqual([
        {
          code: 'enum-label-removed',
          severity: 'danger',
          enumType: status,
          changes: [change],
          facts: { label: 'OLD' }
        }
      ]);
    });

    test('a type renamed is a warning, by its later name, with both names as facts', () => {
      const change: Change = {
        type: 'enum-renamed',
        before: { namespace: 'public', name: 'state' },
        after: status
      };

      expect(findingsOf([change])).toEqual([
        {
          code: 'enum-renamed',
          severity: 'warning',
          enumType: status,
          changes: [change],
          facts: { before: 'state', after: 'status' }
        }
      ]);
    });

    test('a type moved is a warning, with both places as facts', () => {
      const after = { namespace: 'audit', name: 'status' };
      const change: Change = { type: 'enum-moved', before: status, after };

      expect(findingsOf([change])).toEqual([
        {
          code: 'enum-moved',
          severity: 'warning',
          enumType: after,
          changes: [change],
          facts: {
            beforeNamespace: 'public',
            beforeName: 'status',
            afterNamespace: 'audit',
            afterName: 'status'
          }
        }
      ]);
    });

    test('a label renamed is a warning, with both labels as facts', () => {
      const change: Change = {
        type: 'enum-label-renamed',
        enumType: status,
        oid: 9,
        before: 'A',
        after: 'B'
      };

      expect(findingsOf([change])).toEqual([
        {
          code: 'enum-label-renamed',
          severity: 'warning',
          enumType: status,
          changes: [change],
          facts: { before: 'A', after: 'B' }
        }
      ]);
    });

    test('a type or label added, labels reordered and a type removed are no finding', () => {
      const changes: Change[] = [
        { type: 'enum-added', enumType: status, labels: ['A'] },
        { type: 'enum-removed', enumType: status, labels: ['A'] },
        { type: 'enum-label-added', enumType: status, label: 'B', index: 1, precededBy: 'A' },
        {
          type: 'enum-labels-reordered',
          enumType: status,
          labels: { before: ['A', 'B'], after: ['B', 'A'] }
        }
      ];

      expect(findingsOf(changes)).toEqual([]);
    });
  });

  test('a constraint or an index changed is no finding of its own', () => {
    const changes: Change[] = [
      { type: 'constraint-renamed', table: at('users'), oid: 1, before: 'a', after: 'b' },
      { type: 'index-renamed', table: at('users'), oid: 2, before: 'c', after: 'd' },
      {
        type: 'constraint-changed',
        table: at('users'),
        before: constraintWith('CHECK (a > 0)'),
        after: constraintWith('CHECK (a > 1)'),
        fields: ['definition']
      },
      {
        type: 'index-changed',
        table: at('users'),
        before: indexWith('x'),
        after: indexWith('y'),
        fields: ['definition']
      }
    ];

    expect(findingsOf(changes)).toEqual([]);
  });
});
