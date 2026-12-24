// `findingsOf` on hand-built changes (and, for a constraint made again under another name, on the
// changes of two snapshots): every rule, the pairing of a replaced column, the order of the
// findings, what is no finding, and several changes at once

import { describe, expect, test } from 'bun:test';

import { diffSnapshots } from '../diff/compare.ts';
import type {
  Change,
  ColumnAdded,
  ColumnFieldChanges,
  ColumnGeneration,
  ConstraintField,
  IndexField,
  TableName
} from '../diff/types.ts';
import { NO_TREES, nothingRead } from '../snapshot/stored.fixtures.ts';
import type {
  ConstraintReference,
  GeneratedKind,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex
} from '../snapshot/types.ts';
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
    notNullValidated: true,
    default: null,
    identity: null,
    generated: null,
    generatedKind: null,
    collation: null,
    typeOver: null,
    typeOid: 23,
    typeModifier: -1,
    collationOid: 0,
    defaultStored: null,
    generatedStored: null
  };
}

// An index named `d` with the given printed definition and the fields a test doesn't care about at
// their plain values, except the given parts
function indexWith(definition: string, parts: Partial<SnapshotIndex> = {}): SnapshotIndex {
  return {
    oid: 2,
    name: 'd',
    definition,
    method: 'btree',
    unique: false,
    columns: [1],
    keyNames: ['a'],
    includes: [],
    includeNames: [],
    expressionsStored: null,
    predicateStored: null,
    nullsNotDistinct: false,
    valid: true,
    options: null,
    ...parts
  };
}

// A check constraint named `c` with the given printed definition and the fields a test doesn't
// care about at their plain values, except the given parts
function constraintWith(
  definition: string,
  parts: Partial<SnapshotConstraint> = {}
): SnapshotConstraint {
  return {
    oid: 1,
    name: 'c',
    kind: 'check',
    definition,
    columns: [1],
    columnNames: ['a'],
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    references: null,
    checkStored: null,
    noInherit: false,
    backingIndexOid: null,
    backingStored: null,
    ...parts
  };
}

// A kept column of `users` whose fields changed; `generation` is what the diff says of it when the
// later column is generated
function changed(fields: ColumnFieldChanges, name = 'qty', generation?: ColumnGeneration): Change {
  const change: Change = { type: 'column-changed', table: at('users'), column: { name }, fields };
  return generation === undefined ? change : { ...change, generation };
}

// A kept column of `users` that is virtual after, whose fields changed; it is NOT NULL when told so
function virtualChanged(
  fields: ColumnFieldChanges,
  notNull = false,
  expression = '(a + 1)'
): Change {
  return changed(fields, 'total', { kind: 'virtual', expression, notNull });
}

// The code and severity of what a type change from one type to another is found as
function typeFinding(before: string, after: string) {
  const [found] = findingsOf([changed({ type: { before, after } })]);
  return { code: found?.code, severity: found?.severity };
}

// The column a finding is about; none for a finding about an enum type, a constraint or an index
function columnOf(finding: Finding): string | null {
  return 'column' in finding ? finding.column : null;
}

// The note a column of `users` gets for a change, with the facts its code states
function note(
  code: TableFindingCode,
  name: string,
  change: Change,
  facts: FindingFacts
): TableFinding {
  return {
    code,
    severity: 'note',
    table: at('users'),
    column: name,
    changes: [change],
    facts,
    partitions: []
  };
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
        facts: { kind: 'table' },
        partitions: []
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
        facts: { type: 'integer', virtual: false },
        partitions: []
      }
    ]);
  });

  test('a virtual column removed is a warning: it stores no data, so none is lost', () => {
    const virtual = { ...column('total'), generated: '(a + 1)', generatedKind: 'virtual' } as const;
    const change: Change = { type: 'column-removed', table: at('users'), column: virtual };

    expect(findingsOf([change])).toEqual([
      {
        code: 'column-dropped',
        severity: 'warning',
        table: at('users'),
        column: 'total',
        changes: [change],
        facts: { type: 'integer', virtual: true },
        partitions: []
      }
    ]);
  });

  test('a stored generated column removed is a danger: it holds data', () => {
    const stored = { ...column('total'), generated: '(a + 1)', generatedKind: 'stored' } as const;
    const change: Change = { type: 'column-removed', table: at('users'), column: stored };

    expect(findingsOf([change]).map((found) => [found.severity, found.facts.virtual])).toEqual([
      ['danger', false]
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
          facts: {
            before: 'integer',
            after: 'text',
            virtual: false,
            afterVirtual: false,
            beforeExpression: null,
            afterExpression: null
          },
          partitions: []
        }
      ]);
    });

    describe('of a virtual column', () => {
      // A virtual column `total` of the given type and expression
      function virtual(
        type: string,
        expression: string | null,
        kind: GeneratedKind = 'virtual'
      ): SnapshotColumn {
        return {
          ...column('total', type),
          generated: expression,
          generatedKind: expression === null ? null : kind
        };
      }

      // The findings of `total` dropped as the first column and added again as the second
      function replacedWith(dropped: SnapshotColumn, again: SnapshotColumn): Finding[] {
        return findingsOf([
          { type: 'column-removed', table: at('users'), column: dropped },
          { type: 'column-added', table: at('users'), column: again }
        ]);
      }

      test('added again the same is a note: it stores no data, so none is lost', () => {
        const [found] = replacedWith(virtual('integer', '(a + 1)'), virtual('integer', '(a + 1)'));

        expect(found?.severity).toBe('note');
        expect(found?.facts).toEqual({
          before: 'integer',
          after: 'integer',
          virtual: true,
          afterVirtual: true,
          beforeExpression: '(a + 1)',
          afterExpression: '(a + 1)'
        });
      });

      test.each([
        { name: 'another expression', again: virtual('integer', '(a + 2)') },
        { name: 'another type', again: virtual('bigint', '(a + 1)') },
        { name: 'a stored column', again: virtual('integer', '(a + 1)', 'stored') },
        { name: 'a plain column', again: virtual('integer', null) }
      ])('added again as $name is a warning: what a read of it gives changes', ({ again }) => {
        const found = replacedWith(virtual('integer', '(a + 1)'), again);

        expect(found.map((one) => [one.code, one.severity])).toEqual([
          ['column-replaced', 'warning']
        ]);
      });

      test('carries what the new column is as facts', () => {
        const [found] = replacedWith(
          virtual('integer', '(a + 1)'),
          virtual('bigint', '(a + 2)', 'stored')
        );

        expect(found?.facts).toEqual({
          before: 'integer',
          after: 'bigint',
          virtual: true,
          afterVirtual: false,
          beforeExpression: '(a + 1)',
          afterExpression: '(a + 2)'
        });
      });

      test('that was stored is a danger, whatever the new column is', () => {
        const found = replacedWith(
          virtual('integer', '(a + 1)', 'stored'),
          virtual('integer', '(a + 1)')
        );

        expect(found.map((one) => [one.code, one.severity])).toEqual([
          ['column-replaced', 'danger']
        ]);
      });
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
          facts: { expression: null },
          partitions: []
        }
      ]);
    });

    test('with a default or an identity is no finding', () => {
      expect(findingsOf([addedNotNull({ default: '0' })])).toEqual([]);
      expect(findingsOf([addedNotNull({ identity: 'always' })])).toEqual([]);
    });

    test.each(['stored', 'virtual'] as const)(
      'with a %s expression is a danger that names it: a row can compute NULL',
      (kind) => {
        const change = addedNotNull({ generated: '(a * 2)', generatedKind: kind });

        expect(findingsOf([change])).toEqual([
          {
            code: 'not-null-added',
            severity: 'danger',
            table: at('users'),
            column: 'b',
            changes: [change],
            facts: { expression: '(a * 2)' },
            partitions: []
          }
        ]);
      }
    );

    test('with an expression that is NOT VALID is a note that names it', () => {
      const change = addedNotNull({
        generated: '(a * 2)',
        generatedKind: 'virtual',
        notNullValidated: false
      });

      expect(
        findingsOf([change]).map((found) => [found.code, found.severity, found.facts])
      ).toEqual([['not-null-added-not-valid', 'note', { expression: '(a * 2)' }]]);
    });

    test('that is NOT VALID with nothing to fill it is a note, and not also the danger', () => {
      const change = addedNotNull({ notNullValidated: false });

      expect(findingsOf([change])).toEqual([
        {
          code: 'not-null-added-not-valid',
          severity: 'note',
          table: at('users'),
          column: 'b',
          changes: [change],
          facts: { expression: null },
          partitions: []
        }
      ]);
    });

    test('that is NOT VALID with a default is no finding, as it counts as filled', () => {
      const change = addedNotNull({ notNullValidated: false, default: '0' });

      expect(findingsOf([change])).toEqual([]);
    });

    test('that replaces a removed column is told as the replacement and as a NOT NULL added', () => {
      const removed: Change = { type: 'column-removed', table: at('users'), column: column('b') };

      expect(findingsOf([removed, addedNotNull()]).map((found) => found.code)).toEqual([
        'column-replaced',
        'not-null-added'
      ]);
    });

    // A virtual column stores no data, so its replacement alone is a warning, while the new
    // column still fails on any table with rows
    test('that replaces a virtual column is a danger beside the replacement', () => {
      const removed: Change = {
        type: 'column-removed',
        table: at('users'),
        column: { ...column('b'), generatedKind: 'virtual', generated: '(a + 1)' }
      };

      expect(
        findingsOf([removed, addedNotNull()]).map((found) => [found.code, found.severity])
      ).toEqual([
        ['column-replaced', 'warning'],
        ['not-null-added', 'danger']
      ]);
    });

    test('that replaces a removed column and is filled is only the replacement', () => {
      const removed: Change = { type: 'column-removed', table: at('users'), column: column('b') };

      expect(
        findingsOf([removed, addedNotNull({ default: '0' })]).map((found) => found.code)
      ).toEqual(['column-replaced']);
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
        facts: { expression: null },
        partitions: []
      }
    ]);
    expect(findingsOf([changed({ notNull: { before: true, after: false } })])).toEqual([]);
  });

  test.each(['stored', 'virtual'] as const)(
    'a NOT NULL added to a %s generated column names its expression, as a row can compute NULL',
    (kind) => {
      const change = changed({ notNull: { before: false, after: true } }, 'total', {
        kind,
        expression: '(a + 1)',
        notNull: true
      });

      expect(
        findingsOf([change]).map((found) => [found.code, found.severity, found.facts])
      ).toEqual([['not-null-added', 'danger', { expression: '(a + 1)' }]]);
    }
  );

  test('a NOT NULL validated is a warning: the migration fails on a row that holds NULL', () => {
    const change = changed({ notNullValidated: { before: false, after: true } });

    expect(findingsOf([change])).toEqual([
      {
        code: 'not-null-validated',
        severity: 'warning',
        table: at('users'),
        column: 'qty',
        changes: [change],
        facts: {},
        partitions: []
      }
    ]);
  });

  // Only drift or two databases move a validated NOT NULL back to not validated
  test('a NOT NULL that stops being validated is no finding', () => {
    const change = changed({ notNullValidated: { before: true, after: false } });

    expect(findingsOf([change])).toEqual([]);
  });

  test('a change of only how a generated column is held is no finding', () => {
    const change = changed({ generatedKind: { before: 'stored', after: 'virtual' } });

    expect(findingsOf([change])).toEqual([]);
  });

  test('a NOT NULL added NOT VALID is a note, and not also a NOT NULL added', () => {
    const change: Change = {
      type: 'column-changed',
      table: at('users'),
      column: { name: 'qty' },
      fields: { notNull: { before: false, after: true } },
      notNullNotValid: true
    };

    expect(findingsOf([change])).toEqual([
      {
        code: 'not-null-added-not-valid',
        severity: 'note',
        table: at('users'),
        column: 'qty',
        changes: [change],
        facts: { expression: null },
        partitions: []
      }
    ]);
  });

  describe('a virtual generated column changed', () => {
    test('in its expression is a note: nothing is rewritten and every read gives the new value', () => {
      const change = virtualChanged({
        generated: { before: '(a + b)', after: '(a * b)' }
      });

      expect(findingsOf([change])).toEqual([
        {
          code: 'generated-changed',
          severity: 'note',
          table: at('users'),
          column: 'total',
          changes: [change],
          facts: { before: '(a + b)', after: '(a * b)', notNull: false },
          partitions: []
        }
      ]);
    });

    test('in its expression while NOT NULL is a warning: every row is checked', () => {
      const change = virtualChanged({ generated: { before: '(a + b)', after: '(a * b)' } }, true);

      expect(findingsOf([change])).toEqual([
        {
          code: 'generated-changed',
          severity: 'warning',
          table: at('users'),
          column: 'total',
          changes: [change],
          facts: { before: '(a + b)', after: '(a * b)', notNull: true },
          partitions: []
        }
      ]);
    });

    test('in its expression and its type is both findings, the type first', () => {
      const change = virtualChanged({
        type: { before: 'integer', after: 'bigint' },
        generated: { before: '(a + b)', after: '(a * b)' }
      });

      expect(findingsOf([change]).map((found) => found.code)).toEqual([
        'type-changed',
        'generated-changed'
      ]);
    });

    test('in only how it is held is no finding', () => {
      const stored = changed({ generatedKind: { before: 'stored', after: 'virtual' } }, 'total', {
        kind: 'virtual',
        expression: '(a + b)',
        notNull: false
      });

      expect(findingsOf([stored])).toEqual([]);
    });

    test('from stored to virtual with another expression is no finding', () => {
      const moved = changed(
        {
          generated: { before: '(a + b)', after: '(a * b)' },
          generatedKind: { before: 'stored', after: 'virtual' }
        },
        'total',
        { kind: 'virtual', expression: '(a * b)', notNull: false }
      );

      expect(findingsOf([moved])).toEqual([]);
    });

    test('while stored, in its expression, is no finding yet', () => {
      const stored = changed({ generated: { before: '(a + b)', after: '(a * b)' } }, 'total', {
        kind: 'stored',
        expression: '(a * b)',
        notNull: false
      });

      expect(findingsOf([stored])).toEqual([]);
    });

    test('and told virtual comes as a fact of the generated column dropped or added', () => {
      const added = changed({ generated: { before: null, after: '(a + 1)' } }, 'total', {
        kind: 'virtual',
        expression: '(a + 1)',
        notNull: false
      });
      const removed = changed(
        {
          generated: { before: '(a + 1)', after: null },
          generatedKind: { before: 'virtual', after: null }
        },
        'total'
      );

      expect(findingsOf([added, removed]).map((found) => [found.code, found.facts])).toEqual([
        ['generated-added', { expression: '(a + 1)', virtual: true }],
        ['generated-removed', { expression: '(a + 1)', virtual: true }]
      ]);
    });

    test('and stored is told not virtual when it stops being generated', () => {
      const removed = changed(
        {
          generated: { before: '(a + 1)', after: null },
          generatedKind: { before: 'stored', after: null }
        },
        'total'
      );

      expect(findingsOf([removed]).map((found) => found.facts)).toEqual([
        { expression: '(a + 1)', virtual: false }
      ]);
    });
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
          },
          partitions: []
        }
      ]);
    });

    test('and renamed at once carries both names', () => {
      const change: Change = { type: 'table-moved', before: at('t'), after: at('u', 'other') };

      expect(findingsOf([change])).toMatchObject([
        {
          code: 'table-moved',
          table: at('u', 'other'),
          facts: { beforeName: 't', afterName: 'u', afterNamespace: 'other' },
          partitions: []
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

  test('a partition attached, detached or with other bounds is a warning on the table', () => {
    const detached: Change = {
      type: 'partition-detached',
      table: at('t1'),
      parent: at('t', 'audit')
    };
    const attached: Change = {
      type: 'partition-attached',
      table: at('t1'),
      parent: at('u'),
      bound: 'DEFAULT'
    };
    const moved: Change = {
      type: 'partition-bound-changed',
      table: at('t2'),
      parent: at('u'),
      bound: { before: 'FOR VALUES IN (1)', after: 'DEFAULT' }
    };

    expect(findingsOf([detached, attached, moved])).toEqual([
      {
        code: 'partition-detached',
        severity: 'warning',
        table: at('t1'),
        column: null,
        changes: [detached],
        facts: { parentNamespace: 'audit', parentName: 't' },
        partitions: []
      },
      {
        code: 'partition-attached',
        severity: 'warning',
        table: at('t1'),
        column: null,
        changes: [attached],
        facts: { parentNamespace: 'public', parentName: 'u', bound: 'DEFAULT' },
        partitions: []
      },
      {
        code: 'partition-bound-changed',
        severity: 'warning',
        table: at('t2'),
        column: null,
        changes: [moved],
        facts: {
          parentNamespace: 'public',
          parentName: 'u',
          before: 'FOR VALUES IN (1)',
          after: 'DEFAULT'
        },
        partitions: []
      }
    ]);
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
      expect(typeFinding('numeric(10,2)', 'integer')).toEqual({
        code: 'type-changed',
        severity: 'danger'
      });
    });

    test('of a numeric type that always fits an integer type is a warning', () => {
      expect(typeFinding('numeric(5,0)', 'bigint')).toEqual({
        code: 'type-changed',
        severity: 'warning'
      });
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
        beforeOver: null,
        afterOver: null,
        rewrites: null,
        canLoseData: null,
        virtual: false,
        readsCanFail: false,
        notNull: false
      });
    });

    test('carries both types and what PostgreSQL does as facts', () => {
      const [found] = findingsOf([changed({ type: { before: 'integer', after: 'bigint' } })]);

      expect(found?.facts).toEqual({
        before: 'integer',
        after: 'bigint',
        beforeOver: null,
        afterOver: null,
        rewrites: true,
        canLoseData: false,
        virtual: false,
        readsCanFail: false,
        notNull: false
      });
    });

    test('carries the types under each side’s domain as the facts beforeOver and afterOver', () => {
      const change: Change = {
        type: 'column-changed',
        table: at('users'),
        column: { name: 'qty' },
        fields: { type: { before: 'public.d', after: 'public.d' } },
        typeOver: { before: 'integer', after: 'bigint' },
        notNull: false
      };

      const [found] = findingsOf([change]);

      expect(found?.code).toBe('type-changed-unknown');
      expect([found?.facts.beforeOver, found?.facts.afterOver]).toEqual(['integer', 'bigint']);
    });

    test('carries whether the column is NOT NULL after, as the diff tells it', () => {
      const change: Change = {
        type: 'column-changed',
        table: at('users'),
        column: { name: 'qty' },
        fields: { type: { before: 'integer', after: 'bigint' } },
        notNull: true
      };

      expect(findingsOf([change]).map((found) => found.facts.notNull)).toEqual([true]);
    });

    test('carries a generated column’s own NOT NULL as the fact', () => {
      const change = changed({ type: { before: 'bigint', after: 'integer' } }, 'total', {
        kind: 'stored',
        expression: '(a + 1)',
        notNull: true
      });

      expect(findingsOf([change]).map((found) => found.facts.notNull)).toEqual([true]);
    });

    describe('of a column virtual before and after', () => {
      // What a type change of `total`, virtual on both sides, is found as: its code, severity and
      // facts
      function virtualType(before: string, after: string) {
        const [found] = findingsOf([virtualChanged({ type: { before, after } })]);
        return { code: found?.code, severity: found?.severity, facts: found?.facts };
      }

      test('that widens is a note: nothing is rewritten, lost or failed on a read', () => {
        expect(virtualType('integer', 'bigint')).toEqual({
          code: 'type-changed',
          severity: 'note',
          facts: {
            before: 'integer',
            after: 'bigint',
            beforeOver: null,
            afterOver: null,
            rewrites: false,
            canLoseData: false,
            virtual: true,
            readsCanFail: false,
            notNull: false
          }
        });
      });

      test('that narrows is a warning, as a later read can fail where a value does not fit', () => {
        expect(virtualType('integer', 'smallint')).toEqual({
          code: 'type-changed',
          severity: 'warning',
          facts: {
            before: 'integer',
            after: 'smallint',
            beforeOver: null,
            afterOver: null,
            rewrites: false,
            canLoseData: false,
            virtual: true,
            readsCanFail: true,
            notNull: false
          }
        });
      });

      test('that is NOT NULL carries the fact notNull', () => {
        const [found] = findingsOf([
          virtualChanged({ type: { before: 'integer', after: 'smallint' } }, true)
        ]);

        expect(found?.facts).toMatchObject({ virtual: true, readsCanFail: true, notNull: true });
      });

      test('that bfloo has not measured is a warning of the same code, never the unknown one', () => {
        expect(virtualType('date', 'timestamp without time zone')).toMatchObject({
          code: 'type-changed',
          severity: 'warning',
          facts: { rewrites: false, canLoseData: false, virtual: true, readsCanFail: true }
        });
      });

      test('text to integer, which only two databases can differ by, is a warning that a read can fail', () => {
        expect(virtualType('text', 'integer')).toMatchObject({
          code: 'type-changed',
          severity: 'warning',
          facts: { rewrites: false, canLoseData: false, virtual: true, readsCanFail: true }
        });
      });
    });

    test('of a stored generated column is told as any column is', () => {
      const change = changed({ type: { before: 'bigint', after: 'integer' } }, 'total', {
        kind: 'stored',
        expression: '(a + 1)',
        notNull: false
      });

      expect(findingsOf([change]).map((found) => [found.severity, found.facts.virtual])).toEqual([
        ['danger', false]
      ]);
    });

    test('of a column that becomes virtual with it is told as any column is', () => {
      const change = changed(
        {
          type: { before: 'bigint', after: 'integer' },
          generatedKind: { before: 'stored', after: 'virtual' }
        },
        'total',
        { kind: 'virtual', expression: '(a + 1)', notNull: false }
      );

      expect(findingsOf([change]).map((found) => [found.severity, found.facts.virtual])).toEqual([
        ['danger', false]
      ]);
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
        facts: { before: 'users', after: 'people' },
        partitions: []
      },
      {
        code: 'column-renamed',
        severity: 'warning',
        table: at('people'),
        column: 'email',
        changes: [renamed],
        facts: { before: 'mail', after: 'email' },
        partitions: []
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
      note('generated-added', 'c', c, { expression: 'x * 2', virtual: false }),
      note('generated-removed', 'd', d, { expression: 'x * 2', virtual: false }),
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
        column: { name: 'qty' },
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
          facts: { label: 'OLD' },
          partitions: []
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
          facts: { before: 'state', after: 'status' },
          partitions: []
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
          },
          partitions: []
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
          facts: { before: 'A', after: 'B' },
          partitions: []
        }
      ]);
    });

    test('a type or label added and a type removed are no finding', () => {
      const changes: Change[] = [
        { type: 'enum-added', enumType: status, labels: ['A'] },
        { type: 'enum-removed', enumType: status, labels: ['A'] },
        { type: 'enum-label-added', enumType: status, label: 'B', index: 1, precededBy: 'A' }
      ];

      expect(findingsOf(changes)).toEqual([]);
    });

    test('labels reordered are a note, by the type, with no facts', () => {
      const change: Change = {
        type: 'enum-labels-reordered',
        enumType: status,
        labels: { before: ['A', 'B'], after: ['B', 'A'] }
      };

      expect(findingsOf([change])).toEqual([
        {
          code: 'enum-labels-reordered',
          severity: 'note',
          enumType: status,
          changes: [change],
          facts: {},
          partitions: []
        }
      ]);
    });
  });

  describe('a constraint added', () => {
    // A column the same diff adds to `users`, which the key may cover
    const added = (attnum: number, parts: Partial<SnapshotColumn> = {}): ColumnAdded => ({
      type: 'column-added',
      table: at('users'),
      column: { ...column(`c${attnum}`), attnum, ...parts }
    });
    const constraintAdded = (parts: Partial<SnapshotConstraint>): Change => ({
      type: 'constraint-added',
      table: at('users'),
      constraint: constraintWith('UNIQUE (c2)', { kind: 'unique', columns: [2], ...parts })
    });
    // The codes the findings of some changes have
    const codes = (changes: Change[]) => findingsOf(changes).map((found) => found.code);

    test.each(['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'] as const)(
      'a %s on a column the table had is a warning that tells its kind',
      (kind) => {
        const change = constraintAdded({ kind, name: 'k', definition: 'DEF' });

        expect(findingsOf([change])).toEqual([
          {
            code: 'constraint-added',
            severity: 'warning',
            table: at('users'),
            constraint: 'k',
            changes: [change],
            facts: {
              kind,
              definition: 'DEF',
              referencesNamespace: null,
              referencesName: null
            },
            partitions: []
          }
        ]);
      }
    );

    test('a foreign key carries the schema and name of the table it points at', () => {
      const references: ConstraintReference = {
        tableOid: 5,
        namespace: 'audit',
        name: 'teams',
        columns: [1],
        columnNames: ['id'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      };
      const change = constraintAdded({ kind: 'foreign-key', references });
      const [found] = findingsOf([change]);

      expect(found?.facts).toMatchObject({ referencesNamespace: 'audit', referencesName: 'teams' });
    });

    test('one added NOT VALID is a note whatever its kind', () => {
      const change = constraintAdded({ kind: 'check', validated: false, definition: 'D' });
      const [found] = findingsOf([change]);

      expect(found).toMatchObject({
        code: 'constraint-added-not-valid',
        severity: 'note',
        facts: { kind: 'check', definition: 'D' }
      });
    });

    test.each(['check', 'foreign-key'] as const)(
      'a %s added NOT ENFORCED is a note of its own, and not told as NOT VALID',
      (kind) => {
        const change = constraintAdded({
          kind,
          enforced: false,
          validated: false,
          definition: 'D'
        });

        expect(findingsOf([change])).toMatchObject([
          {
            code: 'constraint-added-not-enforced',
            severity: 'note',
            facts: { kind, definition: 'D' },
            partitions: []
          }
        ]);
      }
    );

    test('a validated foreign key or unique constraint over only new unfilled columns is a note', () => {
      const foreignKey = codes([added(2), constraintAdded({ kind: 'foreign-key' })]);
      const unique = codes([added(2), constraintAdded({ kind: 'unique' })]);
      const two = codes([added(2), added(3), constraintAdded({ columns: [2, 3] })]);

      expect(foreignKey).toEqual(['constraint-added-on-new-columns']);
      expect(unique).toEqual(['constraint-added-on-new-columns']);
      expect(two).toEqual(['constraint-added-on-new-columns']);
    });

    test('that note carries the kind, the definition and the table a foreign key points at', () => {
      const references: ConstraintReference = {
        tableOid: 5,
        namespace: 'audit',
        name: 'teams',
        columns: [1],
        columnNames: ['id'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      };
      const change = constraintAdded({ kind: 'foreign-key', definition: 'DEF', references });

      expect(findingsOf([added(2), change])).toEqual([
        {
          code: 'constraint-added-on-new-columns',
          severity: 'note',
          table: at('users'),
          constraint: 'c',
          changes: [change],
          facts: {
            kind: 'foreign-key',
            definition: 'DEF',
            referencesNamespace: 'audit',
            referencesName: 'teams'
          },
          partitions: []
        }
      ]);
    });

    test('one over a new column and an old one is a finding', () => {
      expect(codes([added(2), constraintAdded({ columns: [2, 1] })])).toEqual(['constraint-added']);
    });

    test.each([{ default: '0' }, { identity: 'always' }, { generated: 'a + 1' }] as const)(
      'one over a new column filled by %o is a finding',
      (parts) => {
        expect(codes([added(2, parts), constraintAdded({})])).toEqual(['constraint-added']);
      }
    );

    test.each(['primary-key', 'check', 'exclusion'] as const)(
      'a %s over a new column is a finding',
      (kind) => {
        expect(codes([added(2), constraintAdded({ kind })])).toEqual(['constraint-added']);
      }
    );

    test('a unique constraint that counts NULLs as equal is a finding', () => {
      const changes = [added(2), constraintAdded({ definition: 'UNIQUE NULLS NOT DISTINCT (c2)' })];
      const asked: [string, string][] = [];

      const found = findingsOf(changes, (table, name) => {
        asked.push([table.name, name]);
        return true;
      });

      expect(found.map(({ code }) => code)).toEqual(['constraint-added']);
      expect(asked).toEqual([['users', 'c']]);
    });

    test('a definition that reads like those words is not read: the index behind the key is', () => {
      const definition = 'UNIQUE ("NULLS NOT DISTINCT")';

      expect(codes([added(2), constraintAdded({ definition })])).toEqual([
        'constraint-added-on-new-columns'
      ]);
    });

    test('a column added to another table does not exempt the key', () => {
      const other: Change = { ...added(2), table: at('orders') };

      expect(codes([other, constraintAdded({})])).toEqual(['constraint-added']);
    });

    test('a column added to a table of the same name in another schema does not exempt it', () => {
      const other: Change = { ...added(2), table: at('users', 'audit') };

      expect(codes([other, constraintAdded({})])).toEqual(['constraint-added']);
    });

    test('a key over no column is never exempt, beside a new unfilled column', () => {
      expect(codes([added(2), constraintAdded({ columns: [] })])).toEqual(['constraint-added']);
    });

    test('a NOT VALID foreign key over only new unfilled columns is no finding', () => {
      expect(codes([added(2), constraintAdded({ kind: 'foreign-key', validated: false })])).toEqual(
        []
      );
    });

    // A NOT ENFORCED key checks no new row either, which the new columns do not close, so unlike a
    // NOT VALID one it is not exempt
    test('a NOT ENFORCED foreign key over only new unfilled columns is still a note', () => {
      const change = constraintAdded({
        kind: 'foreign-key',
        enforced: false,
        validated: false
      });

      expect(codes([added(2), change])).toEqual(['constraint-added-not-enforced']);
    });

    test('a NOT VALID foreign key over an old column is still a note of its own', () => {
      const change = constraintAdded({ kind: 'foreign-key', validated: false, columns: [1] });

      expect(codes([added(2), change])).toEqual(['constraint-added-not-valid']);
    });
  });

  describe('a constraint changed', () => {
    // A check constraint changed from one with the given parts to another
    const constraintChanged = (
      fields: ConstraintField[],
      after: Partial<SnapshotConstraint> = {},
      before: Partial<SnapshotConstraint> = {},
      retyped = false
    ): Change => ({
      type: 'constraint-changed',
      table: at('users'),
      before: constraintWith('B', before),
      after: constraintWith('A', after),
      fields,
      ...(retyped ? { retyped: true as const } : {})
    });

    test.each([
      'columns',
      'references',
      'onUpdate',
      'onDelete',
      'match',
      'check',
      'definition'
    ] as const)(
      'a new %s is a warning when the constraint is validated, a note when it is not',
      (field) => {
        const checked = constraintChanged([field]);
        const unchecked = constraintChanged([field], { validated: false });

        expect(findingsOf([checked])).toEqual([
          {
            code: 'constraint-replaced',
            severity: 'warning',
            table: at('users'),
            constraint: 'c',
            changes: [checked],
            facts: {
              kind: 'check',
              before: 'B',
              after: 'A',
              validated: true,
              enforced: true,
              fields: field
            },
            partitions: []
          }
        ]);
        expect(findingsOf([unchecked]).map((found) => found.severity)).toEqual(['note']);
      }
    );

    // A rule replaced by one that is NOT ENFORCED checks no row at all: a note, as a NOT VALID one
    // is (nothing can fail on a row), with the fact the words tell it by
    test('a rule replaced by a NOT ENFORCED one is a note that says it is not enforced', () => {
      const change = constraintChanged(['check', 'enforced'], {
        enforced: false,
        validated: false
      });

      expect(findingsOf([change])).toMatchObject([
        {
          code: 'constraint-replaced',
          severity: 'note',
          facts: { validated: false, enforced: false, fields: 'check,enforced' },
          partitions: []
        }
      ]);
    });

    test('a NOT ENFORCED rule replaced by an enforced and valid one is a warning', () => {
      const change = constraintChanged(
        ['check', 'enforced'],
        {},
        { enforced: false, validated: false }
      );

      expect(findingsOf([change])).toMatchObject([
        { code: 'constraint-replaced', severity: 'warning', facts: { enforced: true } }
      ]);
    });

    test.each([true, false])(
      'a change marked retyped is one constraint-retyped note when validated is %o',
      (validated) => {
        const change = constraintChanged(['check'], { validated }, {}, true);

        expect(findingsOf([change])).toEqual([
          {
            code: 'constraint-retyped',
            severity: 'note',
            table: at('users'),
            constraint: 'c',
            changes: [change],
            facts: { kind: 'check', before: 'B', after: 'A' },
            partitions: []
          }
        ]);
      }
    );

    test('a change of only the check, not marked retyped, is still a replaced finding', () => {
      const change = constraintChanged(['check']);

      expect(findingsOf([change]).map((found) => found.code)).toEqual(['constraint-replaced']);
    });

    test('a rule and a flag together are one replaced finding', () => {
      const change = constraintChanged(['check', 'validated', 'deferrable']);

      expect(findingsOf([change]).map((found) => found.code)).toEqual(['constraint-replaced']);
      expect(findingsOf([change])[0]?.facts.fields).toBe('check,validated,deferrable');
    });

    test('validating is a warning, and becoming NOT VALID a note', () => {
      const validated = constraintChanged(['validated'], { validated: true }, { validated: false });
      const notValid = constraintChanged(['validated'], { validated: false });

      expect(findingsOf([validated])).toEqual([
        {
          code: 'constraint-validated',
          severity: 'warning',
          table: at('users'),
          constraint: 'c',
          changes: [validated],
          facts: { kind: 'check', definition: 'A' },
          partitions: []
        }
      ]);
      expect(findingsOf([notValid])).toEqual([
        {
          code: 'constraint-not-valid',
          severity: 'note',
          table: at('users'),
          constraint: 'c',
          changes: [notValid],
          facts: { kind: 'check', definition: 'A', wasNotEnforced: false },
          partitions: []
        }
      ]);
    });

    // The flag fields a constraint can move without a rule or its validity moving, with the flags
    // the constraint has before and after and the four flag facts the finding then holds
    const FLAGS: {
      fields: ConstraintField[];
      before: Partial<SnapshotConstraint>;
      after: Partial<SnapshotConstraint>;
      flags: FindingFacts;
    }[] = [
      {
        fields: ['deferrable'],
        before: {},
        after: { deferrable: true },
        flags: {
          deferrableBefore: false,
          deferrableAfter: true,
          deferredBefore: false,
          deferredAfter: false
        }
      },
      {
        fields: ['deferrable'],
        before: { deferrable: true },
        after: {},
        flags: {
          deferrableBefore: true,
          deferrableAfter: false,
          deferredBefore: false,
          deferredAfter: false
        }
      },
      {
        fields: ['deferred'],
        before: { deferrable: true },
        after: { deferrable: true, deferred: true },
        flags: {
          deferrableBefore: true,
          deferrableAfter: true,
          deferredBefore: false,
          deferredAfter: true
        }
      },
      {
        fields: ['deferrable', 'deferred'],
        before: {},
        after: { deferrable: true, deferred: true },
        flags: {
          deferrableBefore: false,
          deferrableAfter: true,
          deferredBefore: false,
          deferredAfter: true
        }
      }
    ];

    test.each(FLAGS)(
      'only %o changing is a note with both printed definitions and the flags before and after',
      ({ fields, before, after, flags }) => {
        const change = constraintChanged(fields, after, before);

        expect(findingsOf([change])).toEqual([
          {
            code: 'constraint-deferral-changed',
            severity: 'note',
            table: at('users'),
            constraint: 'c',
            changes: [change],
            facts: { kind: 'check', before: 'B', after: 'A', ...flags },
            partitions: []
          }
        ]);
      }
    );

    test('validated moving too gives the validity finding and this one beside it', () => {
      const change = constraintChanged(['deferred', 'validated'], {}, { validated: false });

      expect(findingsOf([change]).map((found) => found.code)).toEqual([
        'constraint-validated',
        'constraint-deferral-changed'
      ]);
    });

    test('a rule moving with a flag is one replaced finding, with no deferral note', () => {
      const change = constraintChanged(['check', 'deferrable']);

      expect(findingsOf([change]).map((found) => found.code)).toEqual(['constraint-replaced']);
    });

    test('a change with no field is no finding', () => {
      expect(findingsOf([constraintChanged([])])).toEqual([]);
    });

    // The three states of a constraint, as the two flags the snapshot holds
    const VALID = { enforced: true, validated: true };
    const NOT_VALID = { enforced: true, validated: false };
    const NOT_ENFORCED = { enforced: false, validated: false };

    // The change of a constraint from one state to another, as the diff tells it: `enforced` alone
    // for a move into or out of NOT ENFORCED, `validated` alone between the enforced states
    const stateMoved = (
      before: Pick<SnapshotConstraint, 'enforced' | 'validated'>,
      after: Pick<SnapshotConstraint, 'enforced' | 'validated'>,
      parts: Partial<SnapshotConstraint> = {}
    ): Change =>
      constraintChanged(
        [before.enforced === after.enforced ? 'validated' : 'enforced'],
        { ...after, ...parts },
        { ...before, ...parts }
      );

    // Each of the six cells of the table of states: the state a constraint leaves, the one it ends
    // in, and the finding that says it
    test.each([
      {
        from: 'valid',
        to: 'NOT ENFORCED',
        before: VALID,
        after: NOT_ENFORCED,
        code: 'constraint-not-enforced',
        severity: 'note'
      },
      {
        from: 'NOT VALID',
        to: 'NOT ENFORCED',
        before: NOT_VALID,
        after: NOT_ENFORCED,
        code: 'constraint-not-enforced',
        severity: 'note'
      },
      {
        from: 'NOT ENFORCED',
        to: 'valid',
        before: NOT_ENFORCED,
        after: VALID,
        code: 'constraint-enforced',
        severity: 'warning'
      },
      {
        from: 'NOT ENFORCED',
        to: 'NOT VALID',
        before: NOT_ENFORCED,
        after: NOT_VALID,
        code: 'constraint-not-valid',
        severity: 'note'
      },
      {
        from: 'valid',
        to: 'NOT VALID',
        before: VALID,
        after: NOT_VALID,
        code: 'constraint-not-valid',
        severity: 'note'
      },
      {
        from: 'NOT VALID',
        to: 'valid',
        before: NOT_VALID,
        after: VALID,
        code: 'constraint-validated',
        severity: 'warning'
      }
    ])(
      'a constraint moved from $from to $to is one $severity, $code',
      ({ before, after, code, severity }) => {
        const change = stateMoved(before, after);

        expect(findingsOf([change])).toMatchObject([
          { code, severity, table: at('users'), constraint: 'c', changes: [change] }
        ]);
      }
    );

    test.each([
      { to: 'NOT ENFORCED', before: VALID, after: NOT_ENFORCED },
      { to: 'enforced again', before: NOT_ENFORCED, after: VALID }
    ])('a foreign key moved to $to holds the table it points at, for the locks', (move) => {
      const references: ConstraintReference = {
        tableOid: 5,
        namespace: 'audit',
        name: 'teams',
        columns: [1],
        columnNames: ['id'],
        onUpdate: 'no action',
        onDelete: 'no action',
        onDeleteColumns: [],
        onDeleteColumnNames: [],
        match: 'simple'
      };
      const parts: Partial<SnapshotConstraint> = { kind: 'foreign-key', references };

      expect(findingsOf([stateMoved(move.before, move.after, parts)])).toMatchObject([
        {
          facts: {
            kind: 'foreign-key',
            definition: 'A',
            referencesNamespace: 'audit',
            referencesName: 'teams'
          },
          partitions: []
        }
      ]);
    });

    test('a constraint enforced again but NOT VALID says it was NOT ENFORCED, as a fact', () => {
      const fromNotEnforced = stateMoved(NOT_ENFORCED, NOT_VALID);
      const fromValid = stateMoved(VALID, NOT_VALID);

      expect(findingsOf([fromNotEnforced])).toMatchObject([{ facts: { wasNotEnforced: true } }]);
      expect(findingsOf([fromValid])).toMatchObject([{ facts: { wasNotEnforced: false } }]);
    });

    test('a constraint that stays in its state is told by its deferral alone', () => {
      const change = constraintChanged(['deferrable'], NOT_ENFORCED, NOT_ENFORCED);

      expect(findingsOf([change]).map((found) => found.code)).toEqual([
        'constraint-deferral-changed'
      ]);
    });

    test('a move of state and of deferral together gives both findings, the state first', () => {
      const change = constraintChanged(['enforced', 'deferred'], NOT_ENFORCED, VALID);

      expect(findingsOf([change]).map((found) => found.code)).toEqual([
        'constraint-not-enforced',
        'constraint-deferral-changed'
      ]);
    });
  });

  describe('a constraint removed, renamed or made again', () => {
    test('a renamed one is no finding: the rename stays in the list of changes', () => {
      const change: Change = {
        type: 'constraint-renamed',
        table: at('users'),
        oid: 1,
        before: 'a',
        after: 'b'
      };

      expect(findingsOf([change])).toEqual([]);
    });

    // The diff of two snapshots, not a hand-built change: a foreign key made again under another
    // name as the same rule reaches the findings as one made-again change and one finding, not a
    // removal's warning and an addition's
    test('a foreign key the diff tells made again under another name gives one finding', () => {
      // A snapshot of `users` whose one constraint is a foreign key under the name given
      const snapshotWith = (oid: number, name: string): Snapshot => ({
        tables: [
          {
            oid: 1,
            namespace: 'public',
            name: 'users',
            kind: 'table',
            partitionOf: null,
            partitionKey: null,
            columns: [column('id')],
            constraints: [
              constraintWith('FOREIGN KEY (id) REFERENCES public.parent(id)', {
                oid,
                name,
                kind: 'foreign-key',
                references: {
                  tableOid: 50,
                  namespace: 'public',
                  name: 'parent',
                  columns: [1],
                  columnNames: ['id'],
                  onUpdate: 'no action',
                  onDelete: 'no action',
                  onDeleteColumns: [],
                  onDeleteColumnNames: [],
                  match: 'simple'
                }
              })
            ],
            indexes: [],
            clonedConstraints: [],
            clonedIndexes: [],
            trees: NO_TREES
          }
        ],
        enums: [],
        leftOut: [],
        schemas: [],
        references: [],
        ...nothingRead()
      });

      const changes = diffSnapshots(snapshotWith(7, 'fk_old'), snapshotWith(8, 'fk_new'), {
        sameDatabase: true
      });

      expect(changes.map((change) => change.type)).toEqual(['constraint-made-again']);
      expect(findingsOf(changes)).toMatchObject([
        {
          code: 'constraint-made-again',
          severity: 'warning',
          constraint: 'fk_new',
          facts: { beforeName: 'fk_old', afterName: 'fk_new' },
          partitions: []
        }
      ]);
    });

    describe('a constraint made again', () => {
      // A constraint dropped and added again, as the diff tells it, of the given kind and fields
      const again = (
        kind: SnapshotConstraint['kind'],
        parts: Partial<SnapshotConstraint> = {},
        before = 'k'
      ): Change => ({
        type: 'constraint-made-again',
        table: at('users'),
        before: constraintWith('B', { oid: 1, name: before, kind, ...parts }),
        after: constraintWith('B', { oid: 2, name: 'k', kind, ...parts })
      });

      test.each(['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'] as const)(
        'a validated %s is a warning with the kind and both names as facts',
        (kind) => {
          const change = again(kind, {}, 'old');

          expect(findingsOf([change])).toEqual([
            {
              code: 'constraint-made-again',
              severity: 'warning',
              table: at('users'),
              constraint: 'k',
              changes: [change],
              facts: {
                kind,
                beforeName: 'old',
                afterName: 'k',
                referencesNamespace: null,
                referencesName: null
              },
              partitions: []
            }
          ]);
        }
      );

      // Under one name the migration may have dropped and added it or PostgreSQL may have made it
      // again by itself (a column set to the type it has), so only a note
      test.each(['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'] as const)(
        'a validated %s made again under its name is a note, not a warning',
        (kind) => {
          const change = again(kind);

          expect(findingsOf([change])).toEqual([
            {
              code: 'constraint-made-again',
              severity: 'note',
              table: at('users'),
              constraint: 'k',
              changes: [change],
              facts: {
                kind,
                beforeName: 'k',
                afterName: 'k',
                referencesNamespace: null,
                referencesName: null
              },
              partitions: []
            }
          ]);
        }
      );

      test('a foreign key carries the schema and name of the table it points at', () => {
        const references: ConstraintReference = {
          tableOid: 5,
          namespace: 'audit',
          name: 'teams',
          columns: [1],
          columnNames: ['id'],
          onUpdate: 'no action',
          onDelete: 'no action',
          onDeleteColumns: [],
          onDeleteColumnNames: [],
          match: 'simple'
        };

        expect(findingsOf([again('foreign-key', { references })])).toMatchObject([
          { facts: { referencesNamespace: 'audit', referencesName: 'teams' } }
        ]);
      });

      test.each(['foreign-key', 'check'] as const)(
        'a %s that is NOT VALID is no finding, under one name or two',
        (kind) => {
          expect(findingsOf([again(kind, { validated: false })])).toEqual([]);
          expect(findingsOf([again(kind, { validated: false }, 'old')])).toEqual([]);
        }
      );

      // A made-again constraint keeps its state, so one NOT ENFORCED checks no row, as a NOT VALID
      // one does not, and is as silent
      test.each(['foreign-key', 'check'] as const)(
        'a %s that is NOT ENFORCED is no finding either, under one name or two',
        (kind) => {
          const parts = { enforced: false, validated: false };

          expect(findingsOf([again(kind, parts)])).toEqual([]);
          expect(findingsOf([again(kind, parts, 'old')])).toEqual([]);
        }
      );

      test.each(['primary-key', 'unique', 'exclusion'] as const)(
        'a %s builds its index again whatever its validity',
        (kind) => {
          expect(findingsOf([again(kind, { validated: false })])).toMatchObject([
            { code: 'constraint-made-again' }
          ]);
        }
      );

      // `isDroppedWith` asks for removals only, so a constraint made again over a column the diff
      // drops is not taken for one PostgreSQL dropped with it
      test('is told though a column it covers is dropped in the same diff', () => {
        const dropped: Change = {
          type: 'column-removed',
          table: at('users'),
          column: column('mail')
        };

        expect(findingsOf([dropped, again('unique')]).map((found) => found.code)).toEqual([
          'column-dropped',
          'constraint-made-again'
        ]);
      });
    });

    test('a removed one is a warning, whatever its kind', () => {
      const change: Change = {
        type: 'constraint-removed',
        table: at('users'),
        constraint: constraintWith('FOREIGN KEY (a)', { name: 'fk', kind: 'foreign-key' })
      };

      expect(findingsOf([change])).toEqual([
        {
          code: 'constraint-removed',
          severity: 'warning',
          table: at('users'),
          constraint: 'fk',
          changes: [change],
          facts: { kind: 'foreign-key', definition: 'FOREIGN KEY (a)' },
          partitions: []
        }
      ]);
    });
  });

  describe('an index added', () => {
    const addedColumn = (attnum: number): ColumnAdded => ({
      type: 'column-added',
      table: at('users'),
      column: { ...column(`c${attnum}`), attnum }
    });
    const indexAdded = (parts: Partial<SnapshotIndex>): Change => ({
      type: 'index-added',
      table: at('users'),
      index: indexWith('D', parts)
    });

    test('a unique one is a warning, any other a note', () => {
      const unique = indexAdded({ unique: true });
      const plain = indexAdded({});

      expect(findingsOf([unique])).toEqual([
        {
          code: 'unique-index-added',
          severity: 'warning',
          table: at('users'),
          index: 'd',
          changes: [unique],
          facts: { definition: 'D' },
          partitions: []
        }
      ]);
      expect(findingsOf([plain])).toMatchObject([{ code: 'index-added', severity: 'note' }]);
    });

    test.each([true, false])('an INVALID one (unique: %p) is a warning of its own', (unique) => {
      const change = indexAdded({ unique, valid: false });

      expect(findingsOf([change])).toMatchObject([{ code: 'index-invalid', severity: 'warning' }]);
    });

    test('a unique index over only new unfilled columns is the note of an index added', () => {
      const change = indexAdded({ unique: true, columns: [2, 3] });

      expect(findingsOf([addedColumn(2), addedColumn(3), change])).toEqual([
        {
          code: 'index-added',
          severity: 'note',
          table: at('users'),
          index: 'd',
          changes: [change],
          facts: { definition: 'D', unique: true },
          partitions: []
        }
      ]);
    });

    test('a plain index carries the fact that it is not unique', () => {
      const change = indexAdded({});

      expect(findingsOf([change])[0]?.facts).toEqual({ definition: 'D', unique: false });
    });

    test.each([
      ['an old column', { columns: [2, 1] }],
      ['an expression', { columns: [0] }],
      ['NULLs counted as equal', { columns: [2], nullsNotDistinct: true }]
    ])('a unique index over %s is a finding', (_name, parts) => {
      const change = indexAdded({ unique: true, ...parts });

      expect(findingsOf([addedColumn(2), change]).map((found) => found.code)).toEqual([
        'unique-index-added'
      ]);
    });

    test.each([{ default: '0' }, { identity: 'always' }, { generated: 'a + 1' }] as const)(
      'a unique index over a new column filled by %o is a finding',
      (parts) => {
        const filled: Change = {
          type: 'column-added',
          table: at('users'),
          column: { ...column('c2'), attnum: 2, ...parts }
        };
        const change = indexAdded({ unique: true, columns: [2] });

        expect(findingsOf([filled, change]).map((found) => found.code)).toEqual([
          'unique-index-added'
        ]);
      }
    );

    test('a unique index over a column added to a table of the same name elsewhere is a finding', () => {
      const other: Change = { ...addedColumn(2), table: at('users', 'audit') };
      const change = indexAdded({ unique: true, columns: [2] });

      expect(findingsOf([other, change]).map((found) => found.code)).toEqual([
        'unique-index-added'
      ]);
    });

    test('a unique index over no column is never exempt, beside a new unfilled column', () => {
      const change = indexAdded({ unique: true, columns: [] });

      expect(findingsOf([addedColumn(2), change]).map((found) => found.code)).toEqual([
        'unique-index-added'
      ]);
    });

    test('an INVALID unique index over only new unfilled columns is still index-invalid', () => {
      const change = indexAdded({ unique: true, valid: false, columns: [2] });

      expect(findingsOf([addedColumn(2), change])).toMatchObject([
        { code: 'index-invalid', severity: 'warning' }
      ]);
    });

    test('a plain index over a new column is still a note', () => {
      const change = indexAdded({ columns: [2] });

      expect(findingsOf([addedColumn(2), change]).map((found) => found.code)).toEqual([
        'index-added'
      ]);
    });
  });

  describe('an index removed or changed', () => {
    const indexChanged = (
      fields: IndexField[],
      after: Partial<SnapshotIndex> = {},
      before: Partial<SnapshotIndex> = {}
    ): Change => ({
      type: 'index-changed',
      table: at('users'),
      before: indexWith('B', before),
      after: indexWith('A', after),
      fields
    });
    const codes = (change: Change) => findingsOf([change]).map((found) => found.code);

    test('a unique one removed is a warning, any other a note', () => {
      const unique: Change = {
        type: 'index-removed',
        table: at('users'),
        index: indexWith('U', { unique: true })
      };
      const plain: Change = { ...unique, index: indexWith('P') };

      expect(findingsOf([unique])).toMatchObject([
        {
          code: 'unique-index-removed',
          severity: 'warning',
          index: 'd',
          facts: { definition: 'U' },
          partitions: []
        }
      ]);
      expect(findingsOf([plain])).toMatchObject([{ code: 'index-removed', severity: 'note' }]);
    });

    test.each([
      'method',
      'unique',
      'columns',
      'includes',
      'expressions',
      'predicate',
      'nullsNotDistinct',
      'definition'
    ] as const)('a new %s is a replaced index: a warning when unique, else a note', (field) => {
      const plain = indexChanged([field]);
      const unique = indexChanged([field], { unique: true });

      expect(findingsOf([plain])).toMatchObject([
        {
          code: 'index-replaced',
          severity: 'note',
          index: 'd',
          facts: { before: 'B', after: 'A', unique: false, uniqueBefore: false, fields: field },
          partitions: []
        }
      ]);
      expect(findingsOf([unique])).toMatchObject([
        { code: 'index-replaced', severity: 'warning', facts: { unique: true } }
      ]);
    });

    test('a unique index made non-unique is a warning that tells it was unique', () => {
      const change = indexChanged(['unique'], { unique: false }, { unique: true });

      expect(findingsOf([change])).toMatchObject([
        {
          code: 'index-replaced',
          severity: 'warning',
          facts: { unique: false, uniqueBefore: true, fields: 'unique' },
          partitions: []
        }
      ]);
    });

    test('a unique index that stays unique is a warning too', () => {
      const change = indexChanged(['columns'], { unique: true }, { unique: true });

      expect(findingsOf([change])).toMatchObject([
        { severity: 'warning', facts: { unique: true, uniqueBefore: true } }
      ]);
    });

    test('several changed fields are told comma separated, in the diff order', () => {
      const change = indexChanged(['columns', 'predicate']);

      expect(findingsOf([change])[0]?.facts.fields).toBe('columns,predicate');
    });

    test('going INVALID is a warning, and going valid again no finding', () => {
      expect(codes(indexChanged(['valid'], { valid: false }, { valid: true }))).toEqual([
        'index-invalid'
      ]);
      expect(codes(indexChanged(['valid'], { valid: true }, { valid: false }))).toEqual([]);
    });

    test('changing only the storage options is no finding', () => {
      expect(codes(indexChanged(['options'], { options: ['fillfactor=50'] }))).toEqual([]);
    });

    test('going INVALID and changing otherwise gives the replaced finding, then the invalid', () => {
      const change = indexChanged(['columns', 'valid'], { valid: false });

      expect(codes(change)).toEqual(['index-replaced', 'index-invalid']);
    });

    test('an index renamed is no finding', () => {
      const change: Change = {
        type: 'index-renamed',
        table: at('users'),
        oid: 2,
        before: 'c',
        after: 'd'
      };

      expect(findingsOf([change])).toEqual([]);
    });
  });

  describe('a constraint or index removed together with a drop', () => {
    // A column of `users` the diff removes, with the given attnum
    const droppedColumn = (attnum: number, table = at('users')): Change => ({
      type: 'column-removed',
      table,
      column: { ...column(`c${attnum}`), attnum }
    });
    // A column of `users` the diff adds again under the name a dropped one had
    const readded = (attnum: number): Change => ({
      type: 'column-added',
      table: at('users'),
      column: { ...column(`c${attnum}`), attnum: attnum + 10 }
    });
    // A foreign key of `table` over the given columns, to the given table and columns
    const foreignKeyRemoved = (
      columns: number[],
      to: TableName,
      referenced: number[],
      table = at('users')
    ): Change => ({
      type: 'constraint-removed',
      table,
      constraint: constraintWith('FOREIGN KEY', {
        name: 'fk',
        kind: 'foreign-key',
        columns,
        references: {
          tableOid: 5,
          namespace: to.namespace,
          name: to.name,
          columns: referenced,
          columnNames: referenced.map((attnum) => `c${attnum}`),
          onUpdate: 'no action',
          onDelete: 'no action',
          onDeleteColumns: [],
          onDeleteColumnNames: [],
          match: 'simple'
        }
      })
    });
    // An index of `table` over the given key and included columns
    const indexRemoved = (
      columns: number[],
      includes: number[] = [],
      table = at('users')
    ): Change => ({
      type: 'index-removed',
      table,
      index: indexWith('I', { columns, includes })
    });
    const codes = (changes: Change[]) => findingsOf(changes).map((found) => found.code);

    test('a dropped column tells only the column, not its foreign key and index', () => {
      const changes = [
        droppedColumn(2),
        foreignKeyRemoved([2], at('teams'), [1]),
        indexRemoved([2])
      ];

      expect(codes(changes)).toEqual(['column-dropped']);
    });

    test('an index that covers or includes a dropped column goes with it', () => {
      expect(codes([droppedColumn(3), indexRemoved([1, 3])])).toEqual(['column-dropped']);
      expect(codes([droppedColumn(3), indexRemoved([1], [3])])).toEqual(['column-dropped']);
    });

    test('a check constraint over a dropped column goes with it', () => {
      const check: Change = {
        type: 'constraint-removed',
        table: at('users'),
        constraint: constraintWith('CHECK', { columns: [2] })
      };

      expect(codes([droppedColumn(2), check])).toEqual(['column-dropped']);
    });

    test('a dropped table tells only the table, not the foreign keys that pointed at it', () => {
      const dropped: Change = { type: 'table-removed', table: at('teams'), tableKind: 'table' };
      const changes = [dropped, foreignKeyRemoved([1], at('teams'), [1])];

      expect(codes(changes)).toEqual(['table-dropped']);
    });

    test('a foreign key to a dropped column of another table goes with it', () => {
      const changes = [droppedColumn(4, at('teams')), foreignKeyRemoved([1], at('teams'), [4])];

      expect(codes(changes)).toEqual(['column-dropped']);
    });

    test('a removal no drop explains is still told', () => {
      const changes = [
        droppedColumn(2),
        foreignKeyRemoved([3], at('teams'), [1]),
        indexRemoved([3])
      ];

      expect(codes(changes)).toEqual(['column-dropped', 'constraint-removed', 'index-removed']);
    });

    test('a column dropped in one table does not hide an index of another', () => {
      const changes = [droppedColumn(2), indexRemoved([2], [], at('orders'))];

      expect(codes(changes)).toEqual(['column-dropped', 'index-removed']);
    });

    test('a dropped table of the same name in another schema hides nothing', () => {
      const dropped: Change = {
        type: 'table-removed',
        table: at('teams', 'audit'),
        tableKind: 'table'
      };

      expect(codes([dropped, foreignKeyRemoved([1], at('teams'), [1])])).toEqual([
        'table-dropped',
        'constraint-removed'
      ]);
    });

    test('a column dropped and added again keeps the removals told', () => {
      const changes = [droppedColumn(2), readded(2), indexRemoved([2])];

      expect(codes(changes)).toEqual(['column-replaced', 'index-removed']);
    });

    describe('the finding of the drop holds the changes made with it (as of 2026-11-30)', () => {
      test('an index on the dropped column is among the changes of column-dropped', () => {
        const dropped = droppedColumn(2);
        const index = indexRemoved([2]);

        const [found] = findingsOf([dropped, index]);

        expect(found?.code).toBe('column-dropped');
        expect(found?.changes).toEqual([dropped, index]);
      });

      test('keeps the diff’s order, whichever of the drop and its removals comes first', () => {
        const dropped = droppedColumn(2);
        const index = indexRemoved([1], [2]);
        const check: Change = {
          type: 'constraint-removed',
          table: at('users'),
          constraint: constraintWith('CHECK', { columns: [2] })
        };

        const [found] = findingsOf([index, dropped, check]);

        expect(found?.changes).toEqual([index, dropped, check]);
      });

      test('a foreign key of another table to a dropped table is among the changes of table-dropped', () => {
        const dropped: Change = { type: 'table-removed', table: at('teams'), tableKind: 'table' };
        const key = foreignKeyRemoved([1], at('teams'), [1], at('orders'));

        const [found] = findingsOf([dropped, key]);

        expect(found?.code).toBe('table-dropped');
        expect(found?.changes).toEqual([dropped, key]);
      });

      test('a foreign key to a dropped column of another table is among the changes of column-dropped', () => {
        const dropped = droppedColumn(4, at('teams'));
        const key = foreignKeyRemoved([1], at('teams'), [4], at('orders'));

        const [found] = findingsOf([dropped, key]);

        expect(found?.code).toBe('column-dropped');
        expect(found?.changes).toEqual([dropped, key]);
      });

      test('gives a foreign key to the drop of a column of its own table before the one it points at', () => {
        const own = droppedColumn(2);
        const pointed = droppedColumn(4, at('teams'));
        const key = foreignKeyRemoved([2], at('teams'), [4]);

        const found = findingsOf([own, pointed, key]);

        expect(found.map((one) => one.changes)).toEqual([[own, key], [pointed]]);
      });

      test('gives a foreign key to the drop of a column of its own table before a dropped table it points at', () => {
        const own = droppedColumn(2);
        const teams: Change = { type: 'table-removed', table: at('teams'), tableKind: 'table' };
        const key = foreignKeyRemoved([2], at('teams'), [4]);

        const found = findingsOf([own, teams, key]);

        expect(found.map((one) => one.changes)).toEqual([[own, key], [teams]]);
      });

      test('gives an index over two dropped columns only to the first column dropped', () => {
        const first = droppedColumn(2);
        const second = droppedColumn(3);
        const index = indexRemoved([2, 3]);

        const found = findingsOf([first, second, index]);

        expect(found.map((one) => one.changes)).toEqual([[first, index], [second]]);
      });

      test('gives each removal to its own drop when the diff has two', () => {
        const first = droppedColumn(2);
        const second = droppedColumn(3);
        const onFirst = indexRemoved([2]);
        const onSecond = indexRemoved([3]);

        const found = findingsOf([first, second, onSecond, onFirst]);

        expect(found.map((one) => one.changes)).toEqual([
          [first, onFirst],
          [second, onSecond]
        ]);
      });

      test('leaves a removal no drop explains to its own finding', () => {
        const dropped = droppedColumn(2);
        const unrelated = indexRemoved([3]);

        const found = findingsOf([dropped, unrelated]);

        expect(found.map((one) => one.changes)).toEqual([[dropped], [unrelated]]);
      });

      test('keeps the two changes of a replaced column, whose removals are told apart', () => {
        const dropped = droppedColumn(2);
        const again = readded(2);
        const index = indexRemoved([2]);

        const found = findingsOf([dropped, again, index]);

        expect(found.map((one) => one.changes)).toEqual([[dropped, again], [index]]);
      });
    });
  });

  test('constraint, index and column findings keep the changes order', () => {
    const changes: Change[] = [
      {
        type: 'index-removed',
        table: at('users'),
        index: indexWith('x', { unique: true })
      },
      changed({ notNull: { before: false, after: true } }),
      {
        type: 'constraint-changed',
        table: at('users'),
        before: constraintWith('B'),
        after: constraintWith('A', { deferrable: true }),
        fields: ['deferrable']
      },
      { type: 'partition-detached', table: at('t1'), parent: at('t') }
    ];

    expect(findingsOf(changes).map((found) => found.code)).toEqual([
      'unique-index-removed',
      'not-null-added',
      'constraint-deferral-changed',
      'partition-detached'
    ]);
  });
});
