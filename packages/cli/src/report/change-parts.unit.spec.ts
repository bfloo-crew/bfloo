// `changeParts`: every type of change told in the short words the terminal's tree of changes shows,
// where it sits, a sign and a few words, with no Markdown; and the words of `change-words.ts` it is
// made from: the traits of a column shown whole, a constraint's or index's change told by its
// flags and its stored causes, a list of labels and a table's kind, held here through the parts

import { describe, expect, test } from 'bun:test';

import { changesAcross } from '../diff/across.fixtures.ts';
import { diffSnapshots } from '../diff/compare.ts';
import type { Change, ConstraintField } from '../diff/types.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { at, CHANGES, column, constraint, enumAt, indexOf } from '../review/review.fixtures.ts';
import type { Snapshot, SnapshotColumn, SnapshotConstraint } from '../snapshot/types.ts';
import { changeParts, type ChangeParts } from './change-parts.ts';
import { withTable } from './drift.fixtures.ts';

// A table's group
const table = (name: string): ChangeParts['group'] => ({ kind: 'table', name });
// An enum type's group
const type = (name: string): ChangeParts['group'] => ({ kind: 'type', name });

// What each type of change in `CHANGES` comes to. A `Record` over every type, so a type with no
// entry here is a type error
const PARTS: Record<Change['type'], ChangeParts> = {
  'table-added': { group: table('users'), object: null, sign: '+', text: 'table added' },
  'table-removed': {
    group: table('events'),
    object: null,
    sign: '-',
    text: 'partitioned table removed'
  },
  'table-renamed': {
    group: table('people'),
    object: null,
    sign: '~',
    text: 'renamed from users'
  },
  'table-moved': {
    group: table('audit.users'),
    object: null,
    sign: '~',
    text: 'moved from users'
  },
  'table-kind-changed': {
    group: table('events'),
    object: null,
    sign: '~',
    text: 'changes from a plain table to a partitioned table'
  },
  'partition-key-changed': {
    group: table('events'),
    object: null,
    sign: '~',
    text: 'partition key changes from RANGE (created_at) to LIST (region)'
  },
  'partition-attached': {
    group: table('events_2026'),
    object: null,
    sign: '~',
    text: 'attached to events as a partition FOR VALUES FROM (1) TO (10)'
  },
  'partition-bound-changed': {
    group: table('events_2026'),
    object: null,
    sign: '~',
    text: 'partition of events changes its bounds from FOR VALUES FROM (1) TO (10) to FOR VALUES FROM (1) TO (20)'
  },
  'partition-detached': {
    group: table('events_2026'),
    object: null,
    sign: '~',
    text: 'detached from events: it is a table of its own now'
  },
  'column-added': {
    group: table('users'),
    object: 'age',
    sign: '+',
    text: 'column added (integer, NOT NULL, default 0)'
  },
  'column-removed': { group: table('users'), object: 'email', sign: '-', text: 'column removed' },
  'column-renamed': {
    group: table('users'),
    object: 'name',
    sign: '~',
    text: 'renamed from full_name'
  },
  'column-changed': {
    group: table('users'),
    object: 'id',
    sign: '~',
    text: 'type changed: integer to bigint; NOT NULL added; default added: 0'
  },
  'enum-added': {
    group: type('status'),
    object: null,
    sign: '+',
    text: 'added with NEW, DONE'
  },
  'enum-removed': { group: type('status'), object: null, sign: '-', text: 'removed' },
  'enum-renamed': {
    group: type('status'),
    object: null,
    sign: '~',
    text: 'renamed from state'
  },
  'enum-moved': {
    group: type('audit.status'),
    object: null,
    sign: '~',
    text: 'moved from status'
  },
  'enum-label-added': {
    group: type('status'),
    object: 'NO_SHOW',
    sign: '+',
    text: 'label added after NEW'
  },
  'enum-label-removed': {
    group: type('status'),
    object: 'ARCHIVED',
    sign: '-',
    text: 'label removed'
  },
  'enum-label-renamed': {
    group: type('status'),
    object: 'Flea bites',
    sign: '~',
    text: 'label renamed from Flea bite'
  },
  'enum-labels-reordered': {
    group: type('status'),
    object: null,
    sign: '~',
    text: 'labels change order from NEW, DONE to DONE, NEW'
  },
  'constraint-added': {
    group: table('pet'),
    object: 'pet_clinic_fkey',
    sign: '+',
    text: 'foreign key added as NOT VALID'
  },
  'constraint-removed': {
    group: table('clinic'),
    object: 'clinic_name_key',
    sign: '-',
    text: 'unique constraint removed'
  },
  'constraint-renamed': {
    group: table('pet'),
    object: 'pet_clinic_fkey',
    sign: '~',
    text: 'constraint renamed from pet_fk'
  },
  'constraint-made-again': {
    group: table('pet'),
    object: 'pet_clinic_fkey',
    sign: '~',
    text: 'foreign key dropped and added again, the same rule (it was pet_fk)'
  },
  'constraint-changed': {
    group: table('pet'),
    object: 'pet_clinic_fkey',
    sign: '~',
    text: 'foreign key changes: definition changes from FOREIGN KEY (clinic_id) REFERENCES clinic(id) to FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE; it becomes deferrable'
  },
  'index-added': {
    group: table('pet'),
    object: 'pet_species_idx',
    sign: '+',
    text: 'index added'
  },
  'index-removed': {
    group: table('pet'),
    object: 'pet_name_key',
    sign: '-',
    text: 'unique index removed'
  },
  'index-renamed': {
    group: table('pet'),
    object: 'pet_code_idx',
    sign: '~',
    text: 'index renamed from pet_sku_idx'
  },
  'index-changed': {
    group: table('pet'),
    object: 'pet_species_idx',
    sign: '~',
    text: 'index changes: definition changes from CREATE INDEX pet_species_idx ON public.pet USING btree (species) to CREATE INDEX pet_species_idx ON public.pet USING btree (species, name)'
  }
};

// Every change of the fixtures with its type, in the order the fixtures list them
const ROWS = Object.values(CHANGES).map((change): [Change['type'], Change] => [
  change.type,
  change
]);

describe('changeParts', () => {
  test('is held for every type of change', () => {
    expect(ROWS.map(([type]): string => type).sort()).toEqual(Object.keys(PARTS).sort());
  });

  test.each(ROWS)('tells %s as where it sits, a sign and a few words', (type, change) => {
    expect(changeParts(change)).toEqual(PARTS[type]);
  });

  test.each(ROWS)('tells %s with no code span and no closing stop', (_, change) => {
    const { text } = changeParts(change);

    expect(text).not.toContain('`');
    expect(text).not.toEndWith('.');
  });

  test('cuts a long partition bound as the finding of the same partition does', () => {
    const long = `FOR VALUES IN (${'1, '.repeat(200)}2)`;
    const cut = `${long.slice(0, 300)}…`;
    const attached: Change = {
      type: 'partition-attached',
      table: at('events_2026'),
      parent: at('events'),
      bound: long
    };
    const changed: Change = {
      type: 'partition-bound-changed',
      table: at('events_2026'),
      parent: at('events'),
      bound: { before: long, after: long }
    };

    expect(changeParts(attached).text).toBe(`attached to events as a partition ${cut}`);
    expect(changeParts(changed).text).toBe(
      `partition of events changes its bounds from ${cut} to ${cut}`
    );
  });

  test('tells a constraint made again under one name as made again, with no earlier name', () => {
    const same = constraint('c', 'UNIQUE (a)');
    const change: Change = {
      type: 'constraint-made-again',
      table: at('pet'),
      before: same,
      after: same
    };

    expect(changeParts(change).text).toBe('unique constraint made again, the same rule');
  });

  test('tells an index added INVALID, and a column changed by its fields one by one', () => {
    const invalid: Change = {
      type: 'index-added',
      table: at('pet'),
      index: indexOf('i', 'CREATE INDEX i ON public.pet USING btree (a)', { valid: false })
    };
    const changed: Change = {
      type: 'column-changed',
      table: at('users'),
      column: { name: 'email' },
      fields: {
        type: { before: 'text', after: 'varchar(255)' },
        default: { before: "'a'", after: null },
        collation: { before: 'C', after: 'en_US' }
      }
    };

    expect(changeParts(invalid).text).toBe('index added as INVALID');
    expect(changeParts(changed).text).toBe(
      "type changed: text to varchar(255); default dropped: 'a'; collation changed: C to en_US"
    );
  });

  test('tells the first label of an enum type, a column dropped NOT NULL and a plain column', () => {
    const first: Change = {
      type: 'enum-label-added',
      enumType: enumAt('status'),
      label: 'A',
      index: 0,
      precededBy: null
    };
    const dropped: Change = {
      type: 'column-changed',
      table: at('users'),
      column: { name: 'age' },
      fields: { notNull: { before: true, after: false } }
    };
    const added: Change = { type: 'column-added', table: at('users'), column: column('n', 'text') };

    expect(changeParts(first).text).toBe('label added as the first label');
    expect(changeParts(dropped).text).toBe('NOT NULL dropped');
    expect(changeParts(added).text).toBe('column added (text)');
  });

  test('tells a NOT NULL added NOT VALID and its validity moving, a virtual column and its kind', () => {
    const changed = (extra: Partial<Extract<Change, { type: 'column-changed' }>>): Change => ({
      type: 'column-changed',
      table: at('users'),
      column: { name: 'total' },
      fields: {},
      ...extra
    });

    expect(
      changeParts(
        changed({ fields: { notNull: { before: false, after: true } }, notNullNotValid: true })
      ).text
    ).toBe('NOT NULL added as NOT VALID');
    expect(changeParts(changed({ fields: { notNull: { before: false, after: true } } })).text).toBe(
      'NOT NULL added'
    );
    expect(
      changeParts(changed({ fields: { notNullValidated: { before: false, after: true } } })).text
    ).toBe('NOT NULL validated');
    expect(
      changeParts(changed({ fields: { notNullValidated: { before: true, after: false } } })).text
    ).toBe('NOT NULL made NOT VALID');
    expect(
      changeParts(changed({ fields: { generatedKind: { before: 'stored', after: 'virtual' } } }))
        .text
    ).toBe('generation changed: stored to virtual');
    expect(
      changeParts(
        changed({
          fields: {
            generated: { before: null, after: 'a + b' },
            generatedKind: { before: null, after: 'virtual' }
          }
        })
      ).text
    ).toBe('virtual expression added: a + b');
  });

  test('tells a constraint added NOT ENFORCED, and one that changes its enforcement', () => {
    const notEnforced = constraint('ck', 'CHECK (a > 0) NOT ENFORCED', {
      kind: 'check',
      enforced: false,
      validated: false
    });
    const enforced = constraint('ck', 'CHECK (a > 0)', { kind: 'check' });

    expect(
      changeParts({ type: 'constraint-added', table: at('t'), constraint: notEnforced }).text
    ).toBe('check constraint added as NOT ENFORCED');
    expect(
      changeParts({
        type: 'constraint-changed',
        table: at('t'),
        before: enforced,
        after: notEnforced,
        fields: ['enforced']
      }).text
    ).toBe('check constraint changes: it becomes NOT ENFORCED');
    expect(
      changeParts({
        type: 'constraint-changed',
        table: at('t'),
        before: notEnforced,
        after: enforced,
        fields: ['enforced']
      }).text
    ).toBe('check constraint changes: it is enforced again');
  });

  describe('with the comment’s marks', () => {
    test.each(Object.values(CHANGES).map((change) => ({ type: change.type, change })))(
      'tells $type in the same words, the names inside it in code spans, the place unchanged',
      ({ change }) => {
        const plain = changeParts(change);
        const coded = changeParts(change, CODE_MARKS);

        expect(coded.group).toEqual(plain.group);
        expect(coded.object).toBe(plain.object);
        expect(coded.sign).toBe(plain.sign);
        expect(coded.text.replaceAll('`', '')).toBe(plain.text);
      }
    );

    test('puts a renamed table, a type, a default and a label in code spans', () => {
      const changed: Change = {
        type: 'column-changed',
        table: at('users'),
        column: { name: 'age' },
        fields: {
          type: { before: 'text', after: 'integer' },
          default: { before: null, after: '0' }
        }
      };
      const label: Change = {
        type: 'enum-label-added',
        enumType: enumAt('status'),
        label: 'B',
        index: 1,
        precededBy: 'A'
      };

      expect(changeParts(CHANGES['table-renamed'], CODE_MARKS).text).toBe('renamed from `users`');
      expect(changeParts(changed, CODE_MARKS).text).toBe(
        'type changed: `text` to `integer`; default added: `0`'
      );
      expect(changeParts(label, CODE_MARKS).text).toBe('label added after `A`');
    });

    test('names the types under a domain made again, in a code span each', () => {
      const changed: Change = {
        type: 'column-changed',
        table: at('users'),
        column: { name: 'age' },
        fields: { type: { before: 'public.d', after: 'public.d' } },
        typeOver: { before: 'integer', after: 'bigint' }
      };

      expect(changeParts(changed, CODE_MARKS).text).toBe(
        'type changed: `public.d` (over `integer`) to `public.d` (over `bigint`)'
      );
      expect(changeParts(changed).text).toBe(
        'type changed: public.d (over integer) to public.d (over bigint)'
      );
    });

    test('keeps what a team wrote in one code span on one line, and the group and object plain', () => {
      const hostile = 'a`b\nc';
      const renamed: Change = {
        type: 'column-renamed',
        table: at(hostile),
        attnum: 1,
        before: hostile,
        after: 'x'
      };

      expect(changeParts(renamed, CODE_MARKS)).toEqual({
        group: table(hostile),
        object: 'x',
        sign: '~',
        text: 'renamed from ``a`b\\nc``'
      });
    });
  });
});

// The words of a change as the terminal's tree shows them
function told(change: Change): string {
  return changeParts(change).text;
}

// The words of every change between two snapshots, in the order the diff gives them; the two are
// one database's before and after a migration unless `sameDatabase` says they are two databases
function toldBetween(before: Snapshot, after: Snapshot, sameDatabase = true): string[] {
  const changes = sameDatabase
    ? diffSnapshots(before, after, { sameDatabase: true })
    : changesAcross(before, after);
  return changes.map(told);
}

// A unique constraint `c` of `pet` changed, whose printed definition is the same before and
// after: the earlier one and the later one are given the parts that differ
function samePrinted(
  fields: ConstraintField[],
  before: Partial<SnapshotConstraint> = {},
  after: Partial<SnapshotConstraint> = {}
): Change {
  return {
    type: 'constraint-changed',
    table: at('pet'),
    before: constraint('c', 'D', before),
    after: constraint('c', 'D', after),
    fields
  };
}

// Every kind of constraint, with the noun the words tell it by
const KINDS = [
  ['primary-key', 'primary key'],
  ['unique', 'unique constraint'],
  ['foreign-key', 'foreign key'],
  ['check', 'check constraint'],
  ['exclusion', 'exclusion constraint']
] as const;

// What a team wrote that holds a backtick, a newline, a heading and a mention
const HOSTILE = 'a`b\n# @x';

// The code span `HOSTILE` is shown in
const SPAN = '``a`b\\n# @x``';

// The code span of `HOSTILE` with an `x` added
const SPAN_X = '``a`b\\n# @xx``';

describe('changeParts, from the words of a change', () => {
  describe('of a table and an enum type', () => {
    test('tells a partitioned table added, and a table that stops being partitioned', () => {
      expect(told({ type: 'table-added', table: at('e'), tableKind: 'partitioned' })).toBe(
        'partitioned table added'
      );
      expect(
        told({
          type: 'table-kind-changed',
          table: at('e'),
          tableKind: { before: 'partitioned', after: 'table' }
        })
      ).toBe('changes from a partitioned table to a plain table');
    });

    test('tells an enum type with no labels, in another schema', () => {
      const added = changeParts({
        type: 'enum-added',
        enumType: enumAt('status', 'billing'),
        labels: []
      });

      expect(added).toEqual({
        group: type('billing.status'),
        object: null,
        sign: '+',
        text: 'added with no labels'
      });
      expect(
        changeParts({ type: 'enum-added', enumType: enumAt('s'), labels: [] }, CODE_MARKS).text
      ).toBe('added with no labels');
    });
  });

  describe('of a column', () => {
    test('tells every other field of a changed column, under a table of another schema', () => {
      const parts = changeParts({
        type: 'column-changed',
        table: at('users', 'audit'),
        column: { name: 'id' },
        fields: {
          notNull: { before: true, after: false },
          default: { before: '0', after: null },
          identity: { before: 'always', after: 'by default' },
          generated: { before: 'a + 1', after: 'a + 2' },
          collation: { before: null, after: '"C"' }
        }
      });

      expect(parts).toEqual({
        group: table('audit.users'),
        object: 'id',
        sign: '~',
        text: 'NOT NULL dropped; default dropped: 0; identity changed: always to by default; expression changed: a + 1 to a + 2; collation added: "C"'
      });
    });

    test('shows a default, an expression and a definition printed on several lines on one', () => {
      const printed = "CASE\n    WHEN (a = 'x\ny') THEN 1\n    ELSE 2\nEND";
      const oneLine = "CASE WHEN (a = 'x\ny') THEN 1 ELSE 2 END";

      expect(
        told({
          type: 'column-changed',
          table: at('t'),
          column: { name: 'c' },
          fields: { default: { before: null, after: printed } }
        })
      ).toBe(`default added: ${oneLine}`);
      expect(
        told({
          type: 'column-changed',
          table: at('t'),
          column: { name: 'c' },
          fields: { generated: { before: printed, after: 'a' } }
        })
      ).toBe(`expression changed: ${oneLine} to a`);
      expect(
        told({
          type: 'column-added',
          table: at('t'),
          column: { ...column('c'), default: printed }
        })
      ).toContain(`default ${oneLine}`);
      expect(told(samePrinted(['definition'], { definition: printed }, { definition: 'E' }))).toBe(
        `unique constraint changes: definition changes from ${oneLine} to E`
      );
      // The comment keeps its own form, the line breaks written out in the code span
      expect(
        changeParts(
          {
            type: 'column-changed',
            table: at('t'),
            column: { name: 'c' },
            fields: { default: { before: null, after: printed } }
          },
          CODE_MARKS
        ).text
      ).toContain('\\n');
    });

    test('keeps the hostile fields of a changed column in code spans', () => {
      const change: Change = {
        type: 'column-changed',
        table: at('t'),
        column: { name: 'c' },
        fields: {
          default: { before: '1', after: HOSTILE },
          generated: { before: 'a', after: HOSTILE },
          collation: { before: '"C"', after: HOSTILE }
        }
      };

      expect(changeParts(change, CODE_MARKS).text).toBe(
        `default changed: \`1\` to ${SPAN}; expression changed: \`a\` to ${SPAN}; collation changed: \`"C"\` to ${SPAN}`
      );
    });

    test('shows a column added by its traits: NOT NULL (NOT VALID), virtual, both, or stored', () => {
      const added = (extra: Partial<SnapshotColumn>): string =>
        told({ type: 'column-added', table: at('users'), column: { ...column('c'), ...extra } });

      expect(added({ notNull: true, notNullValidated: false })).toBe(
        'column added (integer, NOT NULL (NOT VALID))'
      );
      expect(added({ generated: 'a + b', generatedKind: 'virtual' })).toBe(
        'column added (integer, generated, virtual)'
      );
      expect(
        added({
          notNull: true,
          notNullValidated: false,
          generated: 'a + b',
          generatedKind: 'virtual'
        })
      ).toBe('column added (integer, NOT NULL (NOT VALID), generated, virtual)');
      expect(added({ generated: 'a + b', generatedKind: 'stored' })).toBe('column added (integer)');
    });

    test('shows the traits of a column added in code spans for the comment', () => {
      const added: Change = {
        type: 'column-added',
        table: at('users'),
        column: { ...column('age'), notNull: true, default: '0' }
      };

      expect(changeParts(added, CODE_MARKS).text).toBe(
        'column added (`integer`, NOT NULL, default `0`)'
      );
    });

    test('tells an expression added or dropped as virtual where the column is, and one changed plainly', () => {
      const generated = (fields: Extract<Change, { type: 'column-changed' }>['fields']): string =>
        told({ type: 'column-changed', table: at('orders'), column: { name: 'total' }, fields });

      expect(
        generated({
          generated: { before: null, after: 'a + b' },
          generatedKind: { before: null, after: 'virtual' }
        })
      ).toBe('virtual expression added: a + b');
      expect(
        generated({
          generated: { before: 'a + b', after: null },
          generatedKind: { before: 'virtual', after: null }
        })
      ).toBe('virtual expression dropped: a + b');
      expect(
        generated({
          generated: { before: null, after: 'a + b' },
          generatedKind: { before: null, after: 'stored' }
        })
      ).toBe('expression added: a + b');
      expect(generated({ generated: { before: 'a + b', after: 'a * b' } })).toBe(
        'expression changed: a + b to a * b'
      );
      expect(
        generated({
          generated: { before: 'a + b', after: 'a * b' },
          generatedKind: { before: 'stored', after: 'virtual' }
        })
      ).toBe('expression changed: a + b to a * b; generation changed: stored to virtual');
    });

    // Each change of the column `a`, from one state to another, as the diff tells it: the diff
    // must hold one change and its words must say something, never be empty
    test.each([
      {
        name: 'a NOT NULL validated',
        before: { notNull: true, notNullValidated: false },
        after: { notNull: true },
        text: 'NOT NULL validated'
      },
      {
        name: 'a NOT NULL that becomes NOT VALID',
        before: { notNull: true },
        after: { notNull: true, notNullValidated: false },
        text: 'NOT NULL made NOT VALID'
      },
      {
        name: 'a NOT NULL added NOT VALID, with no second change of its validity',
        before: {},
        after: { notNull: true, notNullValidated: false },
        text: 'NOT NULL added as NOT VALID'
      },
      {
        name: 'a NOT NULL dropped from a column that was NOT VALID',
        before: { notNull: true, notNullValidated: false },
        after: {},
        text: 'NOT NULL dropped'
      },
      {
        name: 'a stored column made virtual with the same expression',
        before: { generated: '(a * 2)', generatedKind: 'stored' as const },
        after: { generated: '(a * 2)', generatedKind: 'virtual' as const },
        text: 'generation changed: stored to virtual'
      },
      {
        name: 'a column made virtual generated',
        before: {},
        after: { generated: '(a * 2)', generatedStored: '{A}', generatedKind: 'virtual' as const },
        text: 'virtual expression added: (a * 2)'
      }
    ])('tells $name as its words, from the diff of two snapshots', ({ before, after, text }) => {
      const words = toldBetween(
        withTable({ columns: [{ ...column('a'), ...before }] }),
        withTable({ columns: [{ ...column('a'), ...after }] })
      );

      expect(words).toEqual([text]);
    });
  });

  describe('of a constraint', () => {
    test.each(KINDS)('tells a %s added, removed and made again by its noun', (kind, noun) => {
      const made = constraint('c', 'D', { kind });

      expect(told({ type: 'constraint-added', table: at('pet'), constraint: made })).toBe(
        `${noun} added`
      );
      expect(told({ type: 'constraint-removed', table: at('pet'), constraint: made })).toBe(
        `${noun} removed`
      );
      expect(
        told({
          type: 'constraint-made-again',
          table: at('pet'),
          before: constraint('c', 'D', { kind, oid: 1 }),
          after: constraint('c', 'D', { kind, oid: 2 })
        })
      ).toBe(`${noun} made again, the same rule`);
    });

    test('tells a unique constraint made again under two names as dropped and added again', () => {
      const words = told({
        type: 'constraint-made-again',
        table: at('t'),
        before: constraint('u', 'D', { kind: 'unique', oid: 1 }),
        after: constraint('v', 'D', { kind: 'unique', oid: 2 })
      });

      expect(words).toBe('unique constraint dropped and added again, the same rule (it was u)');
    });

    test('says NOT ENFORCED for a constraint added, as that and not as NOT VALID, and not for one removed', () => {
      const notEnforced = constraint('ck', 'CHECK ((a > 0)) NOT ENFORCED', {
        kind: 'check',
        enforced: false,
        validated: false
      });

      expect(told({ type: 'constraint-added', table: at('t'), constraint: notEnforced })).toBe(
        'check constraint added as NOT ENFORCED'
      );
      expect(told({ type: 'constraint-removed', table: at('t'), constraint: notEnforced })).toBe(
        'check constraint removed'
      );
    });

    test('says NOT VALID for a constraint added, not for one removed, whose definition has it', () => {
      const notValid = constraint('fk', 'FOREIGN KEY (p) REFERENCES p(id) NOT VALID', {
        kind: 'foreign-key',
        validated: false
      });

      expect(told({ type: 'constraint-added', table: at('t'), constraint: notValid })).toBe(
        'foreign key added as NOT VALID'
      );
      expect(told({ type: 'constraint-removed', table: at('t'), constraint: notValid })).toBe(
        'foreign key removed'
      );
    });

    test('names the way each changed flag moved, not the stored fields beside it', () => {
      const change = samePrinted(
        ['deferrable', 'deferred', 'validated', 'columns'],
        {},
        { deferrable: true, deferred: true, validated: false }
      );

      expect(told(change)).toBe(
        'unique constraint changes: it becomes deferrable; it becomes initially deferred; it becomes NOT VALID'
      );
    });

    test.each([
      {
        flag: 'validated, false to true',
        field: 'validated',
        before: { validated: false },
        after: {},
        text: 'it is validated'
      },
      {
        flag: 'validated, true to false',
        field: 'validated',
        before: {},
        after: { validated: false },
        text: 'it becomes NOT VALID'
      },
      {
        flag: 'deferrable, false to true',
        field: 'deferrable',
        before: {},
        after: { deferrable: true },
        text: 'it becomes deferrable'
      },
      {
        flag: 'deferrable, true to false',
        field: 'deferrable',
        before: { deferrable: true },
        after: {},
        text: 'it is no longer deferrable'
      },
      {
        flag: 'deferred, false to true',
        field: 'deferred',
        before: {},
        after: { deferred: true },
        text: 'it becomes initially deferred'
      },
      {
        flag: 'deferred, true to false',
        field: 'deferred',
        before: { deferred: true },
        after: {},
        text: 'it becomes initially immediate'
      }
    ] as const)('tells the flag $flag', ({ field, before, after, text }) => {
      expect(told(samePrinted([field], before, after))).toBe(`unique constraint changes: ${text}`);
    });

    test.each(KINDS)('tells a %s by its kind, with a flag after the definition', (kind, noun) => {
      const change: Change = {
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('c', 'D', { kind }),
        after: constraint('c', 'E', { kind, validated: false }),
        fields: ['definition', 'validated']
      };

      expect(told(change)).toBe(
        `${noun} changes: definition changes from D to E; it becomes NOT VALID`
      );
    });

    test.each([
      ['references', 'the table or column it points at is another one of the same name'],
      ['columns', 'a column it uses is another one of the same name'],
      ['onUpdate', 'its ON UPDATE action changes'],
      ['onDelete', 'its ON DELETE action changes'],
      ['match', 'its match type changes'],
      ['check', 'its check expression changes']
    ] as const)(
      'names the cause of a constraint whose %s differs under the same printed definition',
      (field, cause) => {
        expect(told(samePrinted([field]))).toBe(`unique constraint changes: ${cause}`);
      }
    );

    test('tells more than one stored cause in the order a constraint is written', () => {
      expect(told(samePrinted(['references', 'columns']))).toBe(
        'unique constraint changes: a column it uses is another one of the same name; the table or column it points at is another one of the same name'
      );
    });

    test('tells the bare stored form when no field has a cause to name', () => {
      expect(told(samePrinted(['definition']))).toBe(
        'unique constraint changes: its stored form changes'
      );
    });

    test('tells the definition and then the flag when a field that is no flag differs too', () => {
      const change: Change = {
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('c', 'UNIQUE (a)', { columns: [1] }),
        after: constraint('c', 'UNIQUE (b) DEFERRABLE', { columns: [2], deferrable: true }),
        fields: ['columns', 'deferrable']
      };

      expect(told(change)).toBe(
        'unique constraint changes: definition changes from UNIQUE (a) to UNIQUE (b) DEFERRABLE; it becomes deferrable'
      );
    });

    // The flag-only changes of a constraint whose printed definitions differ because they print
    // the flag, each told by its flag words alone
    test.each([
      {
        flag: 'validated, false to true',
        field: 'validated',
        before: ['FOREIGN KEY (a) REFERENCES t(id) NOT VALID', { validated: false }],
        after: ['FOREIGN KEY (a) REFERENCES t(id)', {}],
        text: 'it is validated'
      },
      {
        flag: 'validated, true to false',
        field: 'validated',
        before: ['FOREIGN KEY (a) REFERENCES t(id)', {}],
        after: ['FOREIGN KEY (a) REFERENCES t(id) NOT VALID', { validated: false }],
        text: 'it becomes NOT VALID'
      },
      {
        flag: 'deferrable, false to true',
        field: 'deferrable',
        before: ['UNIQUE (a)', {}],
        after: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
        text: 'it becomes deferrable'
      },
      {
        flag: 'deferrable, true to false',
        field: 'deferrable',
        before: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
        after: ['UNIQUE (a)', {}],
        text: 'it is no longer deferrable'
      },
      {
        flag: 'deferred, false to true',
        field: 'deferred',
        before: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
        after: ['UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', { deferrable: true, deferred: true }],
        text: 'it becomes initially deferred'
      },
      {
        flag: 'deferred, true to false',
        field: 'deferred',
        before: ['UNIQUE (a) DEFERRABLE INITIALLY DEFERRED', { deferrable: true, deferred: true }],
        after: ['UNIQUE (a) DEFERRABLE', { deferrable: true }],
        text: 'it becomes initially immediate'
      }
    ] as const)(
      'tells the flag $flag without the definition, which only prints it',
      ({ field, before, after, text }) => {
        // Only the flag is a field that differs: the printed definitions differ by the flag's words
        const change: Change = {
          type: 'constraint-changed',
          table: at('pet'),
          before: constraint('c', before[0], before[1]),
          after: constraint('c', after[0], after[1]),
          fields: [field]
        };

        expect(told(change)).toBe(`unique constraint changes: ${text}`);
      }
    );

    test('tells a foreign key made again to a table made again, from the diff of two snapshots', () => {
      // A snapshot of the table `t` with a foreign key of the oid given, to the table `pointsAt`
      const withKey = (keyOid: number, pointsAt: number): Snapshot =>
        withTable({
          columns: [column('clinic_id')],
          constraints: [
            constraint('fk', 'FOREIGN KEY (clinic_id) REFERENCES public.clinic(id)', {
              oid: keyOid,
              kind: 'foreign-key',
              references: {
                tableOid: pointsAt,
                namespace: 'public',
                name: 'clinic',
                columns: [1],
                columnNames: ['id'],
                onUpdate: 'no action',
                onDelete: 'no action',
                onDeleteColumns: [],
                onDeleteColumnNames: [],
                match: 'simple'
              }
            })
          ]
        });

      expect(toldBetween(withKey(7, 50), withKey(8, 51))).toEqual([
        'foreign key changes: the table or column it points at is another one of the same name'
      ]);
    });

    test('tells a NOT VALID foreign key validated, from the diff of two snapshots', () => {
      const notValid = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id) NOT VALID', {
        oid: 7,
        kind: 'foreign-key',
        validated: false
      });
      const validated = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id)', {
        oid: 7,
        kind: 'foreign-key'
      });

      expect(
        toldBetween(withTable({ constraints: [notValid] }), withTable({ constraints: [validated] }))
      ).toEqual(['foreign key changes: it is validated']);
    });

    // The constraint `c`, from one state to another, told by the state it ends in
    test.each([
      {
        name: 'a foreign key turned NOT ENFORCED',
        before: {},
        after: { enforced: false, validated: false },
        text: 'it becomes NOT ENFORCED'
      },
      {
        name: 'a foreign key enforced again',
        before: { enforced: false, validated: false },
        after: {},
        text: 'it is enforced again'
      },
      {
        name: 'a NOT ENFORCED constraint made enforced and NOT VALID',
        before: { enforced: false, validated: false },
        after: { validated: false },
        text: 'it is enforced again and NOT VALID'
      },
      {
        name: 'a NOT VALID constraint turned NOT ENFORCED',
        before: { validated: false },
        after: { enforced: false, validated: false },
        text: 'it becomes NOT ENFORCED'
      }
    ])('tells $name by the state it ends in, from the diff of two snapshots', (row) => {
      const base = { oid: 7, kind: 'foreign-key' as const };
      const earlier = constraint('c', 'FOREIGN KEY (a) REFERENCES t(id)', {
        ...base,
        ...row.before
      });
      const later = constraint('c', 'FOREIGN KEY (a) REFERENCES t(id) NOT ENFORCED', {
        ...base,
        ...row.after
      });

      expect(
        toldBetween(withTable({ constraints: [earlier] }), withTable({ constraints: [later] }))
      ).toEqual([`foreign key changes: ${row.text}`]);
    });

    test('tells a unique constraint made again DEFERRABLE, from the diff of two snapshots', () => {
      const plain = constraint('u', 'UNIQUE (a)', { oid: 7 });
      const deferrable = constraint('u', 'UNIQUE (a) DEFERRABLE', { oid: 8, deferrable: true });

      expect(
        toldBetween(withTable({ constraints: [plain] }), withTable({ constraints: [deferrable] }))
      ).toEqual(['unique constraint changes: it becomes deferrable']);
    });

    test('tells a constraint NOT VALID on one of two databases by the flag alone', () => {
      const notValid = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id) NOT VALID', {
        oid: 7,
        kind: 'foreign-key',
        validated: false
      });
      const validated = constraint('fk', 'FOREIGN KEY (a) REFERENCES t(id)', {
        oid: 70,
        kind: 'foreign-key'
      });

      expect(
        toldBetween(
          withTable({ constraints: [validated] }),
          withTable({ constraints: [notValid] }),
          false
        )
      ).toEqual(['foreign key changes: it becomes NOT VALID']);
    });
  });

  describe('of an index', () => {
    test('tells a unique index added, and one added or removed that PostgreSQL holds invalid', () => {
      const invalid = indexOf('inv', 'CREATE UNIQUE INDEX inv', { unique: true, valid: false });

      expect(
        told({
          type: 'index-added',
          table: at('pet'),
          index: indexOf('i', 'CREATE UNIQUE INDEX i', { unique: true })
        })
      ).toBe('unique index added');
      expect(told({ type: 'index-added', table: at('t'), index: invalid })).toBe(
        'unique index added as INVALID'
      );
      expect(told({ type: 'index-removed', table: at('t'), index: invalid })).toBe(
        'unique index removed as INVALID'
      );
    });

    test('tells a changed index by its validity, its stored form, or the definition and then its validity', () => {
      const changed = (
        before: Parameters<typeof indexOf>[2],
        after: Parameters<typeof indexOf>[2],
        fields: Extract<Change, { type: 'index-changed' }>['fields'],
        definitions = ['D', 'D']
      ): string =>
        told({
          type: 'index-changed',
          table: at('pet'),
          before: indexOf('i', definitions[0] ?? '', before),
          after: indexOf('i', definitions[1] ?? '', after),
          fields
        });

      expect(changed({}, { valid: false }, ['valid'])).toBe('index changes: it becomes INVALID');
      expect(changed({}, { options: ['fillfactor=70'] }, ['options'])).toBe(
        'index changes: its stored form changes'
      );
      expect(changed({}, { columns: [3] }, ['columns'])).toBe(
        'index changes: a column it uses is another one of the same name'
      );
      expect(
        changed(
          { unique: true, valid: false },
          { unique: true },
          ['definition', 'valid'],
          ['D', 'E']
        )
      ).toBe('unique index changes: definition changes from D to E; it becomes valid');
    });

    test('tells an index renamed and made INVALID in one migration by the flag words alone', () => {
      const valid = indexOf('old_i', 'CREATE INDEX old_i ON public.pet USING btree (a)', {
        oid: 7
      });
      const invalid = indexOf('new_i', 'CREATE INDEX new_i ON public.pet USING btree (a)', {
        oid: 7,
        valid: false
      });

      expect(
        told({
          type: 'index-changed',
          table: at('pet'),
          before: valid,
          after: invalid,
          fields: ['valid']
        })
      ).toBe('index changes: it becomes INVALID');
    });

    test('tells an index made again that comes back INVALID, from the diff of two snapshots', () => {
      const valid = indexOf('i', 'CREATE INDEX i ON public.t USING btree (a)', { oid: 7 });
      const invalid = indexOf('i', 'CREATE INDEX i ON public.t USING btree (a)', {
        oid: 8,
        valid: false
      });

      expect(
        toldBetween(withTable({ indexes: [valid] }), withTable({ indexes: [invalid] }))
      ).toEqual(['index changes: it becomes INVALID']);
    });

    test('tells a kept index that goes INVALID, from the diff of two snapshots', () => {
      const valid = indexOf('i', 'CREATE INDEX i ON public.t USING btree (a)', { oid: 7 });
      const invalid = indexOf('i', 'CREATE INDEX i ON public.t USING btree (a)', {
        oid: 7,
        valid: false
      });

      expect(
        toldBetween(withTable({ indexes: [valid] }), withTable({ indexes: [invalid] }))
      ).toEqual(['index changes: it becomes INVALID']);
    });
  });

  describe('of a rename and a change together', () => {
    // A change made after a rename holds the earlier name in `before`; the parts name the object
    // by the later name in `after`
    test('names a renamed and changed constraint or index by its later name', () => {
      const changes = diffSnapshots(
        withTable({
          constraints: [constraint('old_u', 'UNIQUE (a)', { oid: 7 })],
          indexes: [indexOf('old_i', 'D', { oid: 8 })]
        }),
        withTable({
          constraints: [constraint('new_u', 'UNIQUE (a)', { oid: 7, deferrable: true })],
          indexes: [indexOf('new_i', 'D', { oid: 8, valid: false })]
        }),
        { sameDatabase: true }
      );

      expect(changes.map((change) => [changeParts(change).object, told(change)])).toEqual([
        ['new_u', 'constraint renamed from old_u'],
        ['new_u', 'unique constraint changes: it becomes deferrable'],
        ['new_i', 'index renamed from old_i'],
        ['new_i', 'index changes: it becomes INVALID']
      ]);
    });

    test('names a changed constraint and index by the later name, given the earlier one first', () => {
      const constraintChanged: Change = {
        type: 'constraint-changed',
        table: at('pet'),
        before: constraint('old', 'D'),
        after: constraint('new', 'D', { deferrable: true }),
        fields: ['deferrable']
      };
      const indexChanged: Change = {
        type: 'index-changed',
        table: at('pet'),
        before: indexOf('old', 'D'),
        after: indexOf('new', 'D', { valid: false }),
        fields: ['valid']
      };

      expect(changeParts(constraintChanged).object).toBe('new');
      expect(changeParts(indexChanged).object).toBe('new');
    });
  });

  describe('with a hostile name', () => {
    test('keeps what a team wrote in a code span for the comment, and the group and object plain', () => {
      const status = enumAt(HOSTILE);
      const changes: Change[] = [
        { type: 'enum-added', enumType: status, labels: [HOSTILE] },
        { type: 'enum-label-removed', enumType: status, label: HOSTILE, index: 0 },
        {
          type: 'constraint-renamed',
          table: at(HOSTILE),
          oid: 1,
          before: HOSTILE,
          after: HOSTILE
        },
        {
          type: 'constraint-added',
          table: at(HOSTILE),
          constraint: constraint(HOSTILE, HOSTILE)
        },
        {
          type: 'constraint-made-again',
          table: at(HOSTILE),
          before: constraint(HOSTILE, HOSTILE),
          after: constraint(HOSTILE, HOSTILE, { oid: 2 })
        },
        { type: 'index-added', table: at(HOSTILE), index: indexOf(HOSTILE, HOSTILE) },
        {
          type: 'constraint-changed',
          table: at(HOSTILE),
          before: constraint(HOSTILE, HOSTILE),
          after: constraint(HOSTILE, `${HOSTILE}x`, { deferrable: true }),
          fields: ['definition', 'deferrable']
        },
        {
          type: 'index-changed',
          table: at(HOSTILE),
          before: indexOf(HOSTILE, HOSTILE),
          after: indexOf(HOSTILE, `${HOSTILE}x`, { valid: false }),
          fields: ['definition', 'valid']
        }
      ];

      const shown = changes.map((change) => changeParts(change, CODE_MARKS));

      expect(shown.map((parts) => parts.text)).toEqual([
        `added with ${SPAN}`,
        'label removed',
        `constraint renamed from ${SPAN}`,
        'unique constraint added',
        'unique constraint made again, the same rule',
        'index added',
        `unique constraint changes: definition changes from ${SPAN} to ${SPAN_X}; it becomes deferrable`,
        `index changes: definition changes from ${SPAN} to ${SPAN_X}; it becomes INVALID`
      ]);
      expect(shown.map((parts) => parts.group.name)).toEqual(Array(8).fill(HOSTILE));
      expect(shown.map((parts) => parts.object)).toEqual([
        null,
        HOSTILE,
        HOSTILE,
        HOSTILE,
        HOSTILE,
        HOSTILE,
        HOSTILE,
        HOSTILE
      ]);
    });

    test('keeps the earlier name of a constraint dropped and added again in a code span', () => {
      const change: Change = {
        type: 'constraint-made-again',
        table: at('t'),
        before: constraint(HOSTILE, 'D'),
        after: constraint('new', 'D', { oid: 2 })
      };

      expect(changeParts(change, CODE_MARKS).text).toBe(
        `unique constraint dropped and added again, the same rule (it was ${SPAN})`
      );
    });
  });
});
