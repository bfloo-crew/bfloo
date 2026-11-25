// `changeParts`: every type of change told in the short words the terminal's tree of changes shows,
// where it sits, a sign and a few words, with no Markdown

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { at, CHANGES, column, constraint, enumAt, indexOf } from '../review/review.fixtures.ts';
import { changeParts, type ChangeParts } from './change-parts.ts';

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
      column: 'email',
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
      column: 'age',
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
      column: 'total',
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
        column: 'age',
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
