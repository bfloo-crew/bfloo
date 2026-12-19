// `driftParts`: where each drift change sits and the words that say which side has what, for every
// type of change that appears across two databases, with the environment's name, no Markdown, and
// the types that never appear across two databases told as changes

import { describe, expect, test } from 'bun:test';

import { changesAcross } from '../diff/across.fixtures.ts';
import type { Change, ColumnFieldChanges, ConstraintField, Difference } from '../diff/types.ts';
import { at, CHANGES, constraint, enumAt, indexOf } from '../review/review.fixtures.ts';
import { changeParts } from './change-parts.ts';
import { driftParts } from './drift-parts.ts';
import { withConstraints } from './drift.fixtures.ts';

// One row for each drift change that appears across two databases: its type, its group's name, its
// object and its words, with the target called `production`
const ROWS: [Change['type'], string, string | null, string][] = [
  ['table-added', 'users', null, 'table only on production'],
  ['table-removed', 'events', null, 'partitioned table missing on production'],
  [
    'table-kind-changed',
    'events',
    null,
    'differs: a partitioned table on production, a plain table expected'
  ],
  [
    'partition-key-changed',
    'events',
    null,
    'differs: split by LIST (region) on production, RANGE (created_at) expected'
  ],
  [
    'partition-attached',
    'events_2026',
    null,
    'differs: a partition of events FOR VALUES FROM (1) TO (10) on production, not a partition expected'
  ],
  [
    'partition-bound-changed',
    'events_2026',
    null,
    'differs: a partition of events with bounds FOR VALUES FROM (1) TO (20) on production, FOR VALUES FROM (1) TO (10) expected'
  ],
  [
    'partition-detached',
    'events_2026',
    null,
    'differs: not a partition on production, a partition of events expected'
  ],
  ['column-added', 'users', 'age', 'column only on production (integer, NOT NULL, default 0)'],
  ['column-removed', 'users', 'email', 'column missing on production'],
  [
    'column-changed',
    'users',
    'id',
    'differs: type bigint on production, integer expected; NOT NULL on production, nullable expected; default 0 on production, none expected'
  ],
  ['enum-added', 'status', null, 'enum type only on production, with NEW, DONE'],
  ['enum-removed', 'status', null, 'enum type missing on production'],
  ['enum-label-added', 'status', 'NO_SHOW', 'label only on production, after NEW'],
  ['enum-label-removed', 'status', 'ARCHIVED', 'label missing on production'],
  [
    'enum-labels-reordered',
    'status',
    null,
    'differs: labels in the order DONE, NEW on production, NEW, DONE expected'
  ],
  ['constraint-added', 'pet', 'pet_clinic_fkey', 'foreign key only on production'],
  ['constraint-removed', 'clinic', 'clinic_name_key', 'unique constraint missing on production'],
  [
    'constraint-changed',
    'pet',
    'pet_clinic_fkey',
    'foreign key differs: definition FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE on production, FOREIGN KEY (clinic_id) REFERENCES clinic(id) expected; deferrable on production, not deferrable expected'
  ],
  ['index-added', 'pet', 'pet_species_idx', 'index only on production'],
  ['index-removed', 'pet', 'pet_name_key', 'unique index missing on production'],
  [
    'index-changed',
    'pet',
    'pet_species_idx',
    'index differs: definition CREATE INDEX pet_species_idx ON public.pet USING btree (species, name) on production, CREATE INDEX pet_species_idx ON public.pet USING btree (species) expected'
  ]
];

// The types that never appear across two databases, told as a change
const FALLBACK_TYPES: Change['type'][] = [
  'table-renamed',
  'table-moved',
  'column-renamed',
  'enum-renamed',
  'enum-moved',
  'enum-label-renamed',
  'constraint-renamed',
  'constraint-made-again',
  'index-renamed'
];

// The words of the column `c` of `t` that differs by the given fields, with the target called
// `production`
function told(fields: ColumnFieldChanges): string {
  return driftParts(
    { type: 'column-changed', table: at('t'), column: { name: 'c' }, fields },
    'production'
  ).text;
}

describe('driftParts', () => {
  test.each(ROWS)('tells %s as a row of the tree', (type, group, object, text) => {
    const parts = driftParts(CHANGES[type], 'production');

    expect([parts.group.name, parts.object, parts.text]).toEqual([group, object, text]);
  });

  test('groups an enum type’s rows under the type, and the rest under their table', () => {
    expect(driftParts(CHANGES['enum-label-added'], 'production').group.kind).toBe('type');
    expect(driftParts(CHANGES['index-added'], 'production').group.kind).toBe('table');
  });

  test.each(ROWS)('names the target as it is given in %s', (type) => {
    expect(driftParts(CHANGES[type], 'the eu database').text).toContain('on the eu database');
  });

  test('names the types under a domain that differs, on the target and as expected', () => {
    const change: Change = {
      type: 'column-changed',
      table: at('users'),
      column: { name: 'id' },
      fields: { type: { before: 'public.d', after: 'public.d' } },
      typeOver: { before: 'integer', after: 'bigint' }
    };

    expect(driftParts(change, 'production').text).toBe(
      'differs: type public.d (over bigint) on production, public.d (over integer) expected'
    );
  });

  test('names the target as it is given', () => {
    expect(driftParts(CHANGES['table-added'], 'staging').text).toBe('table only on staging');
  });

  test.each(ROWS)('shows no Markdown backtick in the row of %s', (type) => {
    expect(driftParts(CHANGES[type], 'production').text).not.toContain('`');
  });

  test('tells a table only the target has, and holds partitioned, as a partitioned table', () => {
    expect(
      driftParts({ type: 'table-added', table: at('e'), tableKind: 'partitioned' }, 'production')
        .text
    ).toBe('partitioned table only on production');
  });

  test('tells an index only the target has, and holds invalid, as INVALID', () => {
    const parts = driftParts(
      {
        type: 'index-added',
        table: at('t'),
        index: indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false })
      },
      'production'
    );

    expect(parts.text).toBe('index only on production as INVALID');
  });

  test('tells an index that is invalid on the target by its validity alone, both ways', () => {
    const valid = indexOf('i', 'CREATE INDEX i ON public.t (a)');
    const invalid = indexOf('i', 'CREATE INDEX i ON public.t (a)', { valid: false });
    const told = (before: typeof valid, after: typeof valid) =>
      driftParts(
        { type: 'index-changed', table: at('t'), before, after, fields: ['valid'] },
        'production'
      ).text;

    expect(told(valid, invalid)).toBe('index differs: INVALID on production, valid expected');
    expect(told(invalid, valid)).toBe('index differs: valid on production, INVALID expected');
  });

  test('tells an index that differs in its definition and its validity, definition first', () => {
    const expected = indexOf('i', 'CREATE INDEX i ON public.t (a)');
    const held = indexOf('i', 'CREATE INDEX i ON public.t (b)', { valid: false });

    expect(
      driftParts(
        {
          type: 'index-changed',
          table: at('t'),
          before: expected,
          after: held,
          fields: ['definition', 'valid']
        },
        'production'
      ).text
    ).toBe(
      'index differs: definition CREATE INDEX i ON public.t (b) on production, CREATE INDEX i ON public.t (a) expected; INVALID on production, valid expected'
    );
  });

  test('leaves the definition out of an index that differs in its validity alone', () => {
    const expected = indexOf('i', 'CREATE INDEX i ON public.t (a)');
    const held = indexOf('i', 'CREATE INDEX i ON public.t (b)', { valid: false });

    expect(
      driftParts(
        { type: 'index-changed', table: at('t'), before: expected, after: held, fields: ['valid'] },
        'production'
      ).text
    ).toBe('index differs: INVALID on production, valid expected');
  });

  test('tells the flags of a constraint that differs, in the way they stand on the target', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const told = (after: Partial<typeof base>, fields: ('deferred' | 'validated')[]) =>
      driftParts(
        {
          type: 'constraint-changed',
          table: at('t'),
          before: base,
          after: { ...base, ...after },
          fields
        },
        'production'
      ).text;

    expect(told({ deferred: true }, ['deferred'])).toBe(
      'check constraint differs: initially deferred on production, initially immediate expected'
    );
    expect(told({ validated: false }, ['validated'])).toBe(
      'check constraint differs: NOT VALID on production, validated expected'
    );
  });

  test('tells one state per side for a constraint that is NOT ENFORCED on one of them', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    // PostgreSQL prints a NOT ENFORCED check with the words, so the printed definitions differ
    const off = {
      ...base,
      enforced: false,
      validated: false,
      definition: 'CHECK ((a > 0)) NOT ENFORCED'
    };
    const told = (before: typeof base, after: typeof base) =>
      driftParts(
        { type: 'constraint-changed', table: at('t'), before, after, fields: ['enforced'] },
        'production'
      ).text;

    expect(told(base, off)).toBe(
      'check constraint differs: NOT ENFORCED on production, enforced expected'
    );
    expect(told(off, { ...base, validated: false })).toBe(
      'check constraint differs: enforced, NOT VALID on production, NOT ENFORCED expected'
    );
  });

  test('says a foreign key turned NOT ENFORCED once', () => {
    const key = constraint('orders_team_fk', 'FOREIGN KEY (team_id) REFERENCES public.teams(id)', {
      kind: 'foreign-key'
    });
    // PostgreSQL prints the state words inside the definition
    const keyOff = {
      ...key,
      enforced: false,
      validated: false,
      definition: 'FOREIGN KEY (team_id) REFERENCES public.teams(id) NOT ENFORCED'
    };
    const drift = changesAcross(withConstraints(key), withConstraints(keyOff));

    expect(drift.map((change) => driftParts(change, 'production').text)).toEqual([
      'foreign key differs: NOT ENFORCED on production, enforced expected'
    ]);
  });

  test('tells a column whose NOT NULL, generation kind or virtual expression differs', () => {
    const told = (change: Extract<Change, { type: 'column-changed' }>) =>
      driftParts(change, 'production').text;
    const column = { type: 'column-changed', table: at('t'), column: { name: 'c' } } as const;

    expect(
      told({
        ...column,
        fields: { notNull: { before: false, after: true } },
        notNullNotValid: true
      })
    ).toBe('differs: NOT NULL (NOT VALID) on production, nullable expected');
    expect(told({ ...column, fields: { notNullValidated: { before: true, after: false } } })).toBe(
      'differs: NOT NULL (NOT VALID) on production, validated expected'
    );
    expect(
      told({ ...column, fields: { generatedKind: { before: 'virtual', after: 'stored' } } })
    ).toBe('differs: generation stored on production, virtual expected');
  });

  test('tells a plain table the target lacks, and one that is plain there and partitioned at the base', () => {
    expect(
      driftParts({ type: 'table-removed', table: at('e'), tableKind: 'table' }, 'production').text
    ).toBe('table missing on production');
    expect(
      driftParts(
        {
          type: 'table-kind-changed',
          table: at('e'),
          tableKind: { before: 'partitioned', after: 'table' }
        },
        'production'
      ).text
    ).toBe('differs: a plain table on production, a partitioned table expected');
  });

  test('tells NOT NULL both ways, and a default only on the target, only expected, or another', () => {
    expect(told({ notNull: { before: false, after: true } })).toBe(
      'differs: NOT NULL on production, nullable expected'
    );
    expect(told({ notNull: { before: true, after: false } })).toBe(
      'differs: nullable on production, NOT NULL expected'
    );
    expect(told({ default: { before: null, after: 'x' } })).toBe(
      'differs: default x on production, none expected'
    );
    expect(told({ default: { before: 'x', after: null } })).toBe(
      'differs: no default on production, x expected'
    );
    expect(told({ default: { before: 'x', after: 'y' } })).toBe(
      'differs: default y on production, x expected'
    );
  });

  test('tells the other fields that may be absent by their own nouns, in another schema', () => {
    const parts = driftParts(
      {
        type: 'column-changed',
        table: at('users', 'audit'),
        column: { name: 'id' },
        fields: {
          identity: { before: 'always', after: 'by default' },
          generated: { before: null, after: 'a + 1' },
          collation: { before: '"C"', after: null }
        }
      },
      'production'
    );

    expect(parts).toEqual({
      group: { kind: 'table', name: 'audit.users' },
      object: 'id',
      text: 'differs: identity by default on production, always expected; expression a + 1 on production, none expected; no collation on production, "C" expected'
    });
  });

  test('tells a NOT NULL validated on the target, and a virtual expression on either side', () => {
    expect(told({ notNullValidated: { before: false, after: true } })).toBe(
      'differs: NOT NULL validated on production, NOT VALID expected'
    );
    expect(told({ generatedKind: { before: 'stored', after: 'virtual' } })).toBe(
      'differs: generation virtual on production, stored expected'
    );
    expect(
      told({
        generated: { before: null, after: 'a + 1' },
        generatedKind: { before: null, after: 'virtual' }
      })
    ).toBe('differs: virtual expression a + 1 on production, none expected');
    expect(
      told({
        generated: { before: 'a + 1', after: null },
        generatedKind: { before: 'virtual', after: null }
      })
    ).toBe('differs: no virtual expression on production, a + 1 expected');
  });

  test('tells an enum type with no labels, in another schema, and a label that comes first', () => {
    const added = driftParts(
      { type: 'enum-added', enumType: enumAt('status', 'billing'), labels: [] },
      'production'
    );
    const first = driftParts(
      {
        type: 'enum-label-added',
        enumType: enumAt('status', 'billing'),
        label: 'FIRST',
        index: 0,
        precededBy: null
      },
      'production'
    );

    expect(added).toEqual({
      group: { kind: 'type', name: 'billing.status' },
      object: null,
      text: 'enum type only on production, with no labels'
    });
    expect(first.text).toBe('label only on production, as the first label');
  });

  test('tells the other flags of a constraint, and the cause of a stored field that differs', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    // The drift text of `base` changed by `after`, with the given fields moving
    const toldWith = (after: Partial<typeof base>, fields: ConstraintField[]) =>
      driftParts(
        {
          type: 'constraint-changed',
          table: at('t'),
          before: base,
          after: { ...base, ...after },
          fields
        },
        'production'
      ).text;

    expect(toldWith({ deferrable: true }, ['deferrable'])).toBe(
      'check constraint differs: deferrable on production, not deferrable expected'
    );
    expect(toldWith({}, ['onDelete'])).toBe(
      'check constraint differs: its ON DELETE action changes'
    );
    expect(toldWith({}, ['definition'])).toBe('check constraint differs: its stored form changes');
  });

  test('tells the states of a constraint NOT ENFORCED on one side, whichever side it is', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    const off = { ...base, enforced: false, validated: false };
    // The drift text of a constraint that goes from `before` to `after`, its `enforced` moving
    const toldBetween = (before: typeof base, after: typeof base) =>
      driftParts(
        { type: 'constraint-changed', table: at('t'), before, after, fields: ['enforced'] },
        'production'
      ).text;

    expect(toldBetween(off, base)).toBe(
      'check constraint differs: enforced on production, NOT ENFORCED expected'
    );
    expect(toldBetween({ ...base, validated: false }, off)).toBe(
      'check constraint differs: NOT ENFORCED on production, enforced, NOT VALID expected'
    );
  });

  test('says a constraint NOT ENFORCED on the base and enforced on the target, or NOT VALID on the target, once', () => {
    const base = constraint('c', 'CHECK (a > 0)', { kind: 'check' });
    // PostgreSQL prints the state words inside the definition, so the printed definitions differ
    const off = {
      ...base,
      enforced: false,
      validated: false,
      definition: `${base.definition} NOT ENFORCED`
    };
    const notValid = { ...base, validated: false, definition: `${base.definition} NOT VALID` };
    // The drift texts of the changes between two databases that hold `before` and `after`
    const toldBetween = (before: typeof base, after: typeof base) =>
      changesAcross(withConstraints(before), withConstraints(after)).map(
        (change) => driftParts(change, 'production').text
      );

    expect(toldBetween(off, base)).toEqual([
      'check constraint differs: enforced on production, NOT ENFORCED expected'
    ]);
    expect(toldBetween(base, notValid)).toEqual([
      'check constraint differs: NOT VALID on production, validated expected'
    ]);
  });

  describe('names what differs', () => {
    // The row of a check of `items` whose stored definition differs by the items given, as the
    // gate shows it with the target called `production`
    const checkTold = (name: string, differences: Difference[]) =>
      driftParts(
        {
          type: 'constraint-changed',
          table: at('items'),
          before: constraint(name, 'CHECK (a)', { kind: 'check' }),
          after: constraint(name, 'CHECK (b)', { kind: 'check' }),
          fields: ['definition'],
          differences
        },
        'production'
      );

    // The row of the index `items_name_idx` of `items` whose definition differs by the items given
    const indexTold = (differences: Difference[]) =>
      driftParts(
        {
          type: 'index-changed',
          table: at('items'),
          before: indexOf('items_name_idx', 'CREATE INDEX a'),
          after: indexOf('items_name_idx', 'CREATE INDEX b'),
          fields: ['definition'],
          differences
        },
        'production'
      );

    test('tells the four rows of the gate’s drift as the mockup shows them', () => {
      const rows = [
        checkTold('users_code_check', [
          {
            part: 'check',
            kind: 'calls',
            before: 'public.norm(text)',
            after: 'extensions.norm(text)'
          }
        ]),
        checkTold('items_name_check', [
          {
            part: 'check',
            kind: 'uses',
            before: 'similarity(text, text) of pg_trgm',
            after: 'similarity(text, text) of your own (public)'
          }
        ]),
        checkTold('items_score_check', [
          { part: 'check', kind: 'constant', before: '0.3', after: '0.4' }
        ]),
        indexTold([
          {
            part: 'index',
            kind: 'operator_class',
            before: 'gin_trgm_ops (gin)',
            after: 'gist_trgm_ops (gist)'
          }
        ])
      ].map((parts) => `${parts.object ?? ''}   ${parts.text}`);

      expect(rows).toEqual([
        'users_code_check   check constraint differs: calls extensions.norm(text) on production, public.norm(text) expected',
        "items_name_check   check constraint differs: uses similarity(text, text) of your own (public) on production, pg_trgm's expected",
        'items_score_check   check constraint differs: the constant 0.4 on production, 0.3 expected',
        'items_name_idx   index differs: operator class gist_trgm_ops (gist) on production, gin_trgm_ops (gin) expected'
      ]);
    });

    // Each kind of difference and the clause it is told as, after the part's noun
    const clauses: [Difference, string][] = [
      [
        {
          part: 'check',
          kind: 'calls',
          before: 'public.norm(text)',
          after: 'extensions.norm(text)'
        },
        'calls extensions.norm(text) on production, public.norm(text) expected'
      ],
      [
        {
          part: 'check',
          kind: 'uses',
          before: 'similarity(text, text) of pg_trgm',
          after: 'similarity(text, text) of your own (public)'
        },
        "uses similarity(text, text) of your own (public) on production, pg_trgm's expected"
      ],
      [
        { part: 'check', kind: 'operator', before: '=(text, text)', after: 'public.=(text, text)' },
        'operator public.=(text, text) on production, =(text, text) expected'
      ],
      [
        { part: 'check', kind: 'type', before: 'integer', after: 'bigint' },
        'type bigint on production, integer expected'
      ],
      [
        { part: 'check', kind: 'collation', before: '"C"', after: 'public.de' },
        'collation public.de on production, "C" expected'
      ],
      [
        {
          part: 'check',
          kind: 'operator_class',
          before: 'gin_trgm_ops (gin)',
          after: 'gist_trgm_ops (gist)'
        },
        'operator class gist_trgm_ops (gist) on production, gin_trgm_ops (gin) expected'
      ],
      [
        { part: 'check', kind: 'relation', before: 'public.owners', after: 'app.owners' },
        'references app.owners on production, public.owners expected'
      ],
      [
        { part: 'check', kind: 'column', before: 'a', after: 'b' },
        'column b on production, a expected'
      ],
      [
        { part: 'check', kind: 'constant', before: '0.3', after: '0.4' },
        'the constant 0.4 on production, 0.3 expected'
      ],
      [
        { part: 'check', kind: 'shape', before: 'CHECK (a)', after: 'CHECK (b)' },
        'definition CHECK (b) on production, CHECK (a) expected'
      ]
    ];

    test.each(clauses)('tells a difference of the kind %p as one clause', (item, clause) => {
      expect(checkTold('c', [item]).text).toBe(`check constraint differs: ${clause}`);
      expect(indexTold([{ ...item, part: 'index' }]).text).toBe(`index differs: ${clause}`);
    });

    test('joins the clauses of a part with semicolons, one for each difference', () => {
      const told = checkTold('c', [
        {
          part: 'check',
          kind: 'calls',
          before: 'public.norm(text)',
          after: 'extensions.norm(text)'
        },
        { part: 'check', kind: 'constant', before: '1', after: '2' }
      ]);

      expect(told.text).toBe(
        'check constraint differs: calls extensions.norm(text) on production, public.norm(text) expected; the constant 2 on production, 1 expected'
      );
    });

    // The row of the column `c` of `t` whose fields differ as given, with what differs named
    const columnTold = (fields: ColumnFieldChanges, differences: Difference[]) =>
      driftParts(
        { type: 'column-changed', table: at('t'), column: { name: 'c' }, fields, differences },
        'production'
      ).text;

    test('says a column’s default and generated expression as a clause for each difference', () => {
      // A name given for the default's call, and a shape for today's clause of the field
      expect(
        columnTold({ default: { before: 'public.gen_code()', after: 'extensions.gen_code()' } }, [
          {
            part: 'default',
            kind: 'calls',
            before: 'public.gen_code()',
            after: 'extensions.gen_code()'
          }
        ])
      ).toBe(
        'differs: default calls extensions.gen_code() on production, public.gen_code() expected'
      );
      expect(
        columnTold({ default: { before: '1', after: '2' } }, [
          { part: 'default', kind: 'shape', before: '1', after: '2' }
        ])
      ).toBe('differs: default 2 on production, 1 expected');
      // The type is one item before the tree's, and the collation one after
      expect(
        columnTold(
          {
            type: { before: 'integer', after: 'bigint' },
            default: { before: '1', after: '2' },
            collation: { before: null, after: 'public.de' }
          },
          [
            { part: 'type', kind: 'type', before: 'integer', after: 'bigint' },
            { part: 'default', kind: 'constant', before: '1', after: '2' },
            { part: 'collation', kind: 'collation', before: 'default', after: 'public.de' }
          ]
        )
      ).toBe(
        'differs: type bigint on production, integer expected; default the constant 2 on production, 1 expected; collation public.de on production, none expected'
      );
    });

    test('says each item of a column under the noun of its own part', () => {
      // The type, two items of the default and the generation expression all differ: the default's
      // two items are the first two of the tree's, never split by their number
      expect(
        columnTold(
          {
            type: { before: 'integer', after: 'bigint' },
            default: { before: 'norm(1)', after: 'norm(2)' },
            generated: { before: 'a + 1', after: 'a + 2' }
          },
          [
            { part: 'type', kind: 'type', before: 'integer', after: 'bigint' },
            {
              part: 'default',
              kind: 'calls',
              before: 'public.norm(text)',
              after: 'app.norm(text)'
            },
            { part: 'default', kind: 'constant', before: '1', after: '2' },
            { part: 'generated', kind: 'constant', before: '1', after: '2' }
          ]
        )
      ).toBe(
        'differs: type bigint on production, integer expected; default calls app.norm(text) on production, public.norm(text) expected; default the constant 2 on production, 1 expected; expression the constant 2 on production, 1 expected'
      );
    });

    // The row of a unique constraint `u` of `items` whose stored definition differs by the items
    // given
    const uniqueTold = (differences: Difference[]) =>
      driftParts(
        {
          type: 'constraint-changed',
          table: at('items'),
          before: constraint('u', 'UNIQUE (a)'),
          after: constraint('u', 'UNIQUE (b)'),
          fields: ['definition'],
          differences
        },
        'production'
      );

    // A row value whose print the stored trees of two databases differ in
    const ROW = "ROW(1, 'x'::text)::public.pair";

    // The row of each part whose two prints are alike or alike but for their blank space, and the
    // line it makes: said once, on both
    const ALIKE: [string, () => string, string][] = [
      [
        'a default printed alike',
        () =>
          columnTold({ default: { before: ROW, after: ROW } }, [
            { part: 'default', kind: 'shape', before: ROW, after: ROW }
          ]),
        `differs: default ${ROW} on both, stored differently`
      ],
      [
        'a generation expression printed alike',
        () =>
          columnTold({ generated: { before: 'a + 1', after: 'a + 1' } }, [
            { part: 'generated', kind: 'shape', before: 'a + 1', after: 'a + 1' }
          ]),
        'differs: expression a + 1 on both, stored differently'
      ],
      [
        'a check printed alike',
        () =>
          checkTold('c', [
            { part: 'check', kind: 'shape', before: 'CHECK (a)', after: 'CHECK (a)' }
          ]).text,
        'check constraint differs: definition CHECK (a) on both, stored differently'
      ],
      [
        'a constraint that is no check, printed alike',
        () =>
          uniqueTold([
            { part: 'constraint', kind: 'shape', before: 'UNIQUE (a)', after: 'UNIQUE (a)' }
          ]).text,
        'unique constraint differs: definition UNIQUE (a) on both, stored differently'
      ],
      [
        'an index printed alike',
        () =>
          indexTold([
            { part: 'index', kind: 'shape', before: 'CREATE INDEX a', after: 'CREATE INDEX a' }
          ]).text,
        'index differs: definition CREATE INDEX a on both, stored differently'
      ],
      [
        'a collation printed alike',
        () => columnTold({ collation: { before: '"C"', after: '"C"' } }, []),
        'differs: collation "C" on both, stored differently'
      ],
      [
        'a default printed alike but for its blank space',
        () =>
          columnTold(
            { default: { before: 'CASE\n  WHEN a THEN 1 END', after: 'CASE WHEN a THEN 1 END' } },
            [
              {
                part: 'default',
                kind: 'shape',
                before: 'CASE\n  WHEN a THEN 1 END',
                after: 'CASE WHEN a THEN 1 END'
              }
            ]
          ),
        'differs: default CASE WHEN a THEN 1 END on both, stored differently'
      ],
      [
        'a check printed alike but for its blank space',
        () =>
          checkTold('c', [
            { part: 'check', kind: 'shape', before: 'CHECK (a\n  > 0)', after: 'CHECK (a > 0)' }
          ]).text,
        'check constraint differs: definition CHECK (a > 0) on both, stored differently'
      ]
    ];

    test.each(ALIKE)('says %s once, on both, stored differently', (_what, told, line) => {
      expect(told()).toBe(line);
    });

    test('says prints that differ as two, each on its side', () => {
      expect(
        columnTold({ default: { before: '1', after: '2' } }, [
          { part: 'default', kind: 'shape', before: '1', after: '2' }
        ])
      ).toBe('differs: default 2 on production, 1 expected');
    });

    test('says a collation two columns follow from their one type by the type’s own, never as nothing', () => {
      // Both columns print none, so the clause is made of the words the difference holds
      expect(
        columnTold({ collation: { before: null, after: null } }, [
          {
            part: 'collation',
            kind: 'collation',
            before: "default (its type's)",
            after: `"C" (its type's)`
          }
        ])
      ).toBe(`differs: collation "C" (its type's) on production, default (its type's) expected`);
    });

    test('shows a definition PostgreSQL printed on several lines on one', () => {
      const printed = "CASE\n    WHEN (a = 'x\ny'::text) THEN 1\n    ELSE 2\nEND";
      // The breaks outside the string go, the one inside it stays (the terminal escapes it)
      const oneLine = "CASE WHEN (a = 'x\ny'::text) THEN 1 ELSE 2 END";

      expect(columnTold({ default: { before: null, after: printed } }, [])).toBe(
        `differs: default ${oneLine} on production, none expected`
      );
      expect(columnTold({ generated: { before: printed, after: null } }, [])).toBe(
        `differs: no expression on production, ${oneLine} expected`
      );
      expect(
        columnTold({ default: { before: printed, after: printed } }, [
          { part: 'default', kind: 'shape', before: printed, after: printed }
        ])
      ).toBe(`differs: default ${oneLine} on both, stored differently`);
      expect(
        checkTold('c', [{ part: 'check', kind: 'shape', before: printed, after: 'CHECK (a)' }]).text
      ).toBe(`check constraint differs: definition CHECK (a) on production, ${oneLine} expected`);
    });

    test('says a partition key whose printed texts are alike once, on both, then each difference', () => {
      const told = (before: string, after: string, differences: Difference[]) =>
        driftParts(
          {
            type: 'partition-key-changed',
            table: at('events'),
            partitionKey: { before, after },
            differences
          },
          'production'
        ).text;

      expect(
        told('RANGE (id)', 'RANGE (id)', [
          { part: 'key', kind: 'operator_class', before: 'int4_ops', after: 'int8_ops' }
        ])
      ).toBe(
        'differs: split by RANGE (id) on both, operator class int8_ops on production, int4_ops expected'
      );
      // Keys printed otherwise are told as today, whatever the items say
      expect(
        told('RANGE (a)', 'LIST (a)', [
          { part: 'key', kind: 'shape', before: 'RANGE (a)', after: 'LIST (a)' }
        ])
      ).toBe('differs: split by LIST (a) on production, RANGE (a) expected');
      // Keys that differ in print and carry items are told as printed, with no `on both`
      expect(
        told('RANGE (a)', 'RANGE (b)', [{ part: 'key', kind: 'column', before: 'a', after: 'b' }])
      ).toBe('differs: split by RANGE (b) on production, RANGE (a) expected');
    });

    test('says bounds printed alike once, on both, then each difference', () => {
      const bound = 'FOR VALUES IN (1)';
      const told = driftParts(
        {
          type: 'partition-bound-changed',
          table: at('events_2026'),
          parent: at('events'),
          bound: { before: bound, after: bound },
          differences: [
            {
              part: 'bound',
              kind: 'constant',
              before: "'a' of public.mood",
              after: "'a' of app.mood"
            }
          ]
        },
        'production'
      );

      expect(told.text).toBe(
        "differs: a partition of events with bounds FOR VALUES IN (1) on both, the constant 'a' of app.mood on production, 'a' of public.mood expected"
      );
    });

    test('says bounds printed otherwise as printed, whatever the items say', () => {
      const told = driftParts(
        {
          type: 'partition-bound-changed',
          table: at('events_2026'),
          parent: at('events'),
          bound: { before: 'FOR VALUES IN (1)', after: 'FOR VALUES IN (2)' },
          differences: [{ part: 'bound', kind: 'constant', before: '1', after: '2' }]
        },
        'production'
      );

      expect(told.text).toBe(
        'differs: a partition of events with bounds FOR VALUES IN (2) on production, FOR VALUES IN (1) expected'
      );
    });

    describe('a uses', () => {
      // The row of a check whose one item is a `uses` of the sides given
      const usesTold = (before: string, after: string) =>
        driftParts(
          {
            type: 'constraint-changed',
            table: at('items'),
            before: constraint('c', 'CHECK (a)', { kind: 'check' }),
            after: constraint('c', 'CHECK (b)', { kind: 'check' }),
            fields: ['definition'],
            differences: [{ part: 'check', kind: 'uses', before, after }]
          },
          'production'
        ).text;

      test('says what an extension expected', () => {
        expect(
          usesTold(
            'similarity(text, text) of pg_trgm',
            'similarity(text, text) of your own (public)'
          )
        ).toBe(
          "check constraint differs: uses similarity(text, text) of your own (public) on production, pg_trgm's expected"
        );
      });

      test('says what PostgreSQL expected', () => {
        expect(usesTold('lower(text) of PostgreSQL', 'lower(text) of citext')).toBe(
          "check constraint differs: uses lower(text) of citext on production, PostgreSQL's expected"
        );
      });

      test('says what a person’s own schema expected as it is', () => {
        expect(usesTold('norm(text) of your own (public)', 'norm(text) of your own (app)')).toBe(
          'check constraint differs: uses norm(text) of your own (app) on production, your own (public) expected'
        );
      });

      test('says two extensions’ functions by the owner of each', () => {
        expect(
          usesTold('similarity(text, text) of pg_trgm', 'similarity(text, text) of citext')
        ).toBe(
          "check constraint differs: uses similarity(text, text) of citext on production, pg_trgm's expected"
        );
      });

      test('says the earlier side whole when it names another function', () => {
        expect(usesTold('norm(text) of pg_trgm', 'lower(text) of citext')).toBe(
          'check constraint differs: uses lower(text) of citext on production, norm(text) of pg_trgm expected'
        );
      });
    });
  });

  test.each(FALLBACK_TYPES)('tells %s as the change it is', (type) => {
    const { group, object, text } = changeParts(CHANGES[type]);

    expect(driftParts(CHANGES[type], 'production')).toEqual({ group, object, text });
  });
});
