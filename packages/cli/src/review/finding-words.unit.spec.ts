// `findingSentence`: the exact sentence of every finding code, and the variants a code has

import { describe, expect, test } from 'bun:test';

import { severityOf } from '../findings/severity.ts';
import type { FindingCode, FindingFacts } from '../findings/types.ts';
import { findingSentence, NOT_NULL_NOT_VALID_EFFECT } from './finding-words.ts';
import { at, CHANGES, FINDINGS, found, foundConstraint, foundIndex } from './review.fixtures.ts';

// The sentence of `constraint-added` for a constraint of the given kind (and a reference)
function addedSentence(kind: string, facts: Record<string, string> = {}): string {
  return findingSentence(foundConstraint('constraint-added', 'warning', { kind, ...facts }, 'x'));
}

// The longest a sentence may be, in characters, for names and definitions of ordinary length: a
// finding is at most two short sentences, so ten of them fit a pull request comment. 290 since a
// foreign key enforced again says its three locks, as a condition (2026-11-26); it was 260. 330
// since a primary key added says its two waits as conditions (2026-12-23)
const LONGEST_SENTENCE = 330;

// The sentence of `constraint-made-again` for a constraint of the given kind, under the later name
// `y` and the earlier one given (`y` for one name, a note; another, a warning), on the ordinary
// table `users`
function madeAgainSentence(kind: string, before: string): string {
  const facts = {
    kind,
    beforeName: before,
    afterName: 'y',
    referencesNamespace: 'audit',
    referencesName: 'teams'
  };
  const severity = before === 'y' ? 'note' : 'warning';
  return findingSentence(foundConstraint('constraint-made-again', severity, facts, 'y'));
}

// What a constraint made again under one name says of the wait, by kind: a condition, as the
// snapshots cannot tell a drop and an add from PostgreSQL making it again by itself
const MADE_AGAIN_ONE_NAME: [string, string, string][] = [
  [
    'foreign-key',
    'Foreign key',
    'writes to `users` and `audit.teams` wait while its rows are checked again.'
  ],
  [
    'check',
    'Check constraint',
    'reads and writes of `users` wait while its rows are checked again.'
  ],
  [
    'primary-key',
    'Primary key',
    'reads and writes of `users` wait while its index is built again.'
  ],
  [
    'unique',
    'Unique constraint',
    'reads and writes of `users` wait while its index is built again.'
  ],
  [
    'exclusion',
    'Exclusion constraint',
    'reads and writes of `users` wait while its index is built again.'
  ]
];

// Each kind made again: its noun in the sentence and what the sentence says after its first part,
// which is what waits
const MADE_AGAIN_KINDS: [string, string, string][] = [
  [
    'foreign-key',
    'Foreign key',
    'Unless it was added NOT VALID and validated after, writes to `users` and `audit.teams` wait while its rows are checked again.'
  ],
  [
    'check',
    'Check constraint',
    'Unless it was added NOT VALID and validated after, reads and writes of `users` wait while its rows are checked again.'
  ],
  [
    'primary-key',
    'Primary key',
    'If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built again.'
  ],
  [
    'unique',
    'Unique constraint',
    'If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built again.'
  ],
  [
    'exclusion',
    'Exclusion constraint',
    'Reads and writes of `users` wait while its index is built again.'
  ]
];

// Each finding code's fixture and the sentence it is told as
const ROWS: [FindingCode, string][] = [
  ['table-dropped', '`users` is dropped: its data is lost.'],
  ['column-dropped', '`users.email` is dropped: its data is lost.'],
  ['column-replaced', '`users.email` is dropped and added again: its data is lost.'],
  ['not-null-added', '`users.age` gets NOT NULL: the migration fails if any row holds NULL.'],
  [
    'not-null-added-not-valid',
    '`users.age` gets NOT NULL NOT VALID: new rows may not hold NULL, and an update of a row that still holds NULL fails until it holds a value; the rows already there are not checked until it is validated.'
  ],
  [
    'not-null-validated',
    "`users.age`'s NOT NULL is validated: the migration fails if any row holds NULL."
  ],
  [
    'type-changed',
    '`users.id` changes from `integer` to `bigint`: PostgreSQL rewrites the table under a full lock.'
  ],
  [
    'type-changed-unknown',
    '`users.score` changes from `point` to `box`: bfloo cannot tell whether this loses data or rewrites the table.'
  ],
  ['table-renamed', '`users` is renamed to `people`: code that still uses the old name fails.'],
  ['table-moved', '`users` moves to `audit.users`: code that still uses the old name fails.'],
  [
    'column-renamed',
    '`users.full_name` is renamed to `users.name`: code that still uses the old name fails.'
  ],
  [
    'identity-added',
    '`users.id` becomes an identity column, GENERATED BY DEFAULT: PostgreSQL fills it when an insert leaves it out.'
  ],
  ['identity-removed', '`users.id` is no longer an identity column.'],
  [
    'generated-added',
    '`users.total` becomes a generated column, computed from `a + b`: inserts and updates cannot set it.'
  ],
  [
    'generated-removed',
    '`users.total` is no longer generated from `a + b`: it keeps its values but is not computed any more.'
  ],
  [
    'generated-changed',
    '`users.total` changes its expression from `(a + b)` to `(a * b)`: it stores no data, so nothing is rewritten, and every read gives the new value at once.'
  ],
  [
    'default-removed',
    "`users.status` loses its default `'new'::text`: an insert that leaves it out no longer gets that value."
  ],
  [
    'enum-renamed',
    'Enum type `state` is renamed to `status`: code that still uses the old name fails.'
  ],
  [
    'enum-moved',
    'Enum type `status` moves to `audit.status`: code that still uses the old name fails.'
  ],
  [
    'enum-label-removed',
    'Label `ARCHIVED` is removed from enum type `status`: the migration fails if any row still holds it.'
  ],
  [
    'enum-label-renamed',
    'Label `Flea bite` of enum type `status` is renamed to `Flea bites`: code that still writes the old label fails.'
  ],
  [
    'partition-detached',
    '`events_2026` is detached from `events`: its rows stay in `events_2026` and are no longer in `events`.'
  ],
  [
    'partition-attached',
    '`events_2026` is attached to `events` as a partition `FOR VALUES FROM (1) TO (10)`: the migration fails if a row of `events_2026` does not fit, and `events_2026` is locked while its rows are checked unless a check constraint already proves they fit.'
  ],
  [
    'partition-bound-changed',
    '`events_2026`, a partition of `events`, changes its bounds from `FOR VALUES FROM (1) TO (10)` to `FOR VALUES FROM (1) TO (20)`: the migration fails if a row of `events_2026` does not fit the new bounds.'
  ],
  [
    'constraint-added',
    'Unique constraint `c` on `users` is added: the migration fails if two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built.'
  ],
  [
    'constraint-added-on-new-columns',
    'Foreign key `c` on `users` is added over only new columns: a row can break it only if the migration fills them first. Unless it was added NOT VALID and validated after, writes to both tables wait while `users` is scanned.'
  ],
  [
    'constraint-added-not-valid',
    'Check constraint `c` on `users` is added NOT VALID: inserts and updates are checked, the rows already there are not until it is validated.'
  ],
  [
    'constraint-added-not-enforced',
    'Check constraint `c` on `users` is added NOT ENFORCED: no row, new or old, is checked against it.'
  ],
  [
    'constraint-validated',
    'Check constraint `c` on `users` is validated: the migration fails if a row breaks it.'
  ],
  [
    'constraint-enforced',
    'Check constraint `c` on `users` is enforced again: PostgreSQL checks every row, and the migration fails if one breaks it.'
  ],
  [
    'constraint-not-valid',
    'Check constraint `c` on `users` becomes NOT VALID: the rows already there are no longer known to hold it.'
  ],
  [
    'constraint-not-enforced',
    'Check constraint `c` on `users` becomes NOT ENFORCED: the database no longer checks any row against it.'
  ],
  [
    'constraint-replaced',
    'Check constraint `c` on `users` changes from `CHECK ((age > 0))` to `CHECK ((age > 18))`: the migration fails if a row breaks the new rule.'
  ],
  [
    'constraint-retyped',
    "Check constraint `c` on `users` changes from `CHECK ((age >= (0)::numeric))` to `CHECK (((age)::numeric >= (0)::numeric))`: PostgreSQL re-writes a check when its column's type changes. bfloo cannot tell whether the migration edited it too."
  ],
  [
    'constraint-deferral-changed',
    'Unique constraint `c` on `users` becomes DEFERRABLE: it can be checked at commit, and INSERT ... ON CONFLICT DO UPDATE, or one naming it, fails.'
  ],
  [
    'constraint-made-again',
    'Unique constraint `c` on `users`, before `b`, is dropped and added again under a new name, the same rule. If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built again.'
  ],
  [
    'constraint-removed',
    'Foreign key `c` on `users` is removed: the database no longer enforces it.'
  ],
  [
    'unique-index-added',
    'Unique index `i` on `users` is added: the migration fails if two rows share a value. If it is not built CONCURRENTLY, writes to `users` wait until it is done.'
  ],
  [
    'index-added',
    'Index `i` on `users` is added: if it is not built CONCURRENTLY, writes to `users` wait until it is done.'
  ],
  [
    'index-invalid',
    "Index `i` on `users` is INVALID: queries do not use it. If a CONCURRENTLY build failed, drop it and build it again; if it is a partitioned table's ON ONLY index, attach an index for every partition."
  ],
  [
    'unique-index-removed',
    'Unique index `i` on `users` is removed: the database no longer refuses rows that share a value.'
  ],
  ['index-removed', 'Index `i` on `users` is removed: queries that used it may get slower.'],
  [
    'index-replaced',
    'Index `i` on `users` changes from `CREATE INDEX i ON public.users USING btree (email)` to `CREATE INDEX i ON public.users USING btree (name)`: if it is not built CONCURRENTLY, writes to `users` wait until it is done.'
  ],
  [
    'enum-labels-reordered',
    'The labels of enum type `status` change order: comparisons and ORDER BY on it follow the new order.'
  ]
];

describe('findingSentence', () => {
  test.each(ROWS)('tells %s', (code, sentence) => {
    expect(findingSentence(FINDINGS[code])).toBe(sentence);
  });

  test('has words for exactly the codes the fixtures hold, so none is left without', () => {
    expect(ROWS.map(([code]): string => code).sort()).toEqual(Object.keys(FINDINGS).sort());
  });

  test('holds every sentence of every code to the limit, so none grows back into a paragraph', () => {
    // Every kind of constraint added, and a foreign key and a unique key over only new columns
    const kinds = ['primary-key', 'unique', 'foreign-key', 'check', 'exclusion'];
    const references = { referencesNamespace: 'audit', referencesName: 'teams' };
    const variants = [
      ...kinds.map((kind) => addedSentence(kind, references)),
      ...['foreign-key', 'unique'].map((kind) =>
        findingSentence(foundConstraint('constraint-added-on-new-columns', 'note', { kind }, 'x'))
      ),
      ...[
        {
          deferrableBefore: false,
          deferredBefore: false,
          deferrableAfter: true,
          deferredAfter: false
        },
        {
          deferrableBefore: true,
          deferredBefore: false,
          deferrableAfter: false,
          deferredAfter: false
        },
        {
          deferrableBefore: true,
          deferredBefore: false,
          deferrableAfter: true,
          deferredAfter: true
        },
        {
          deferrableBefore: true,
          deferredBefore: true,
          deferrableAfter: true,
          deferredAfter: false
        }
      ].map((flags) =>
        findingSentence(
          foundConstraint('constraint-deferral-changed', 'note', { kind: 'foreign-key', ...flags })
        )
      )
    ];
    const again = MADE_AGAIN_KINDS.flatMap(([kind]) => [
      madeAgainSentence(kind, 'y'),
      madeAgainSentence(kind, 'x')
    ]);
    // A foreign key turned NOT ENFORCED and enforced again, the longest of those two codes
    const locks = (['constraint-not-enforced', 'constraint-enforced'] as const).map((code) =>
      findingSentence(
        foundConstraint(code, severityOf(code), { kind: 'foreign-key', ...references })
      )
    );
    const sentences = [
      ...ROWS.map(([code]) => findingSentence(FINDINGS[code])),
      ...variants,
      ...again,
      ...locks
    ];

    expect(sentences.filter((sentence) => sentence.length > LONGEST_SENTENCE)).toEqual([]);
  });

  test.each(MADE_AGAIN_ONE_NAME)('tells a %s made again under its name', (kind, noun, wait) => {
    expect(madeAgainSentence(kind, 'y')).toBe(
      `${noun} \`y\` on \`users\` is made again, the same rule. The two schemas cannot show whether the migration dropped and added it. If it did, ${wait}`
    );
  });

  test.each(MADE_AGAIN_KINDS)('tells a %s made again under a new name', (kind, noun, wait) => {
    expect(madeAgainSentence(kind, 'x')).toBe(
      `${noun} \`y\` on \`users\`, before \`x\`, is dropped and added again under a new name, the same rule. ${wait}`
    );
  });

  test('names a table in another schema with it, and one in public without', () => {
    const finding = found('column-dropped', 'danger', 'id', {}, at('events', 'audit'));

    expect(findingSentence(finding)).toBe('`audit.events.id` is dropped: its data is lost.');
  });

  test('tells a replaced column whose type changed, with both types', () => {
    const finding = found('column-replaced', 'danger', 'email', {
      before: 'integer',
      after: 'text'
    });

    expect(findingSentence(finding)).toBe(
      '`users.email` is dropped and added again, its type changing from `integer` to `text`: its data is lost.'
    );
  });

  test('tells a numeric type that loses scale as rounded', () => {
    const finding = found(
      'type-changed',
      'danger',
      'total',
      { before: 'numeric(10,2)', after: 'numeric(10,1)', rewrites: false, canLoseData: true },
      at('orders')
    );

    expect(findingSentence(finding)).toBe(
      '`orders.total` changes from `numeric(10,2)` to `numeric(10,1)`: values are rounded.'
    );
  });

  test('tells a type change that can fail on a value and rewrites', () => {
    const finding = found('type-changed', 'danger', 'qty', {
      before: 'bigint',
      after: 'integer',
      rewrites: true,
      canLoseData: true
    });

    expect(findingSentence(finding)).toBe(
      '`users.qty` changes from `bigint` to `integer`: the migration fails if a value does not fit, and PostgreSQL rewrites the table under a full lock.'
    );
  });

  test('names the types under a domain made again, in a type change and an unknown one', () => {
    const facts = {
      before: 'public.d',
      after: 'public.d',
      beforeOver: 'integer',
      afterOver: 'bigint'
    };
    const unknown = found('type-changed-unknown', 'danger', 'c', facts);
    const known = found('type-changed', 'danger', 'c', {
      ...facts,
      beforeOver: 'public.d1 over integer',
      afterOver: null,
      rewrites: true,
      canLoseData: false
    });

    expect(findingSentence(unknown)).toContain(
      '`users.c` changes from `public.d` (over `integer`) to `public.d` (over `bigint`):'
    );
    expect(findingSentence(known)).toContain(
      'from `public.d` (over `public.d1` over `integer`) to `public.d`:'
    );
  });

  test('tells a type change that neither rewrites nor loses data', () => {
    const finding = found('type-changed', 'note', 'name', {
      before: 'character varying(10)',
      after: 'character varying(20)',
      rewrites: false,
      canLoseData: false
    });

    expect(findingSentence(finding)).toBe(
      '`users.name` changes from `character varying(10)` to `character varying(20)`: PostgreSQL changes it without rewriting the table.'
    );
  });

  test('tells an always identity column added', () => {
    const finding = found('identity-added', 'note', 'id', { kind: 'always' });

    expect(findingSentence(finding)).toBe(
      '`users.id` becomes an identity column, GENERATED ALWAYS: inserts that give it a value are refused.'
    );
  });

  test('does not promise NULL or a required value for a removed default or identity', () => {
    // A NOT NULL column or one that became an identity fails or fills differently: no claim is made
    const dropped = found('default-removed', 'note', 'a', { before: '5' }, at('t'));
    const identity = found('identity-removed', 'note', 'id', { kind: 'by default' }, at('t'));

    expect(findingSentence(dropped)).not.toContain('NULL');
    expect(findingSentence(identity)).not.toContain('must give');
  });

  test('tells a numeric type that loses scale and whole digits as rounded and failing', () => {
    const finding = found(
      'type-changed',
      'danger',
      'n',
      { before: 'numeric(10,2)', after: 'numeric(5,1)', rewrites: false, canLoseData: true },
      at('t')
    );

    expect(findingSentence(finding)).toBe(
      '`t.n` changes from `numeric(10,2)` to `numeric(5,1)`: values are rounded, and the migration fails if a value does not fit.'
    );
  });

  test('tells equal scale with fewer whole digits as failing, not rounded', () => {
    const finding = found(
      'type-changed',
      'danger',
      'total',
      { before: 'numeric(10,2)', after: 'numeric(8,2)', rewrites: false, canLoseData: true },
      at('orders')
    );

    expect(findingSentence(finding)).toBe(
      '`orders.total` changes from `numeric(10,2)` to `numeric(8,2)`: the migration fails if a value does not fit.'
    );
  });

  test('tells rounded and a rewrite together', () => {
    const finding = found(
      'type-changed',
      'danger',
      'total',
      { before: 'numeric(10,2)', after: 'numeric(12,1)', rewrites: true, canLoseData: true },
      at('orders')
    );

    expect(findingSentence(finding)).toBe(
      '`orders.total` changes from `numeric(10,2)` to `numeric(12,1)`: values are rounded, and PostgreSQL rewrites the table under a full lock.'
    );
  });

  test('tells a scale increase that can lose data as failing on a value', () => {
    const finding = found(
      'type-changed',
      'danger',
      'total',
      { before: 'numeric(10,2)', after: 'numeric(12,3)', rewrites: false, canLoseData: true },
      at('orders')
    );

    expect(findingSentence(finding)).toBe(
      '`orders.total` changes from `numeric(10,2)` to `numeric(12,3)`: the migration fails if a value does not fit.'
    );
  });

  test.each([
    [
      'numeric(10,2)',
      'integer',
      'danger',
      'values are rounded, and PostgreSQL rewrites the table under a full lock'
    ],
    [
      'numeric(10,2)',
      'smallint',
      'danger',
      'values are rounded, the migration fails if a value does not fit, and PostgreSQL rewrites the table under a full lock'
    ],
    [
      'numeric(5,0)',
      'smallint',
      'danger',
      'the migration fails if a value does not fit, and PostgreSQL rewrites the table under a full lock'
    ],
    [
      'numeric',
      'integer',
      'danger',
      'values are rounded, the migration fails if a value does not fit, and PostgreSQL rewrites the table under a full lock'
    ],
    ['numeric(5,0)', 'bigint', 'warning', 'PostgreSQL rewrites the table under a full lock']
  ] as const)(
    'tells a numeric type made %s to %s by what it does to a row',
    (before, after, severity, effect) => {
      const finding = found(
        'type-changed',
        severity,
        'total',
        { before, after, rewrites: true, canLoseData: severity === 'danger' },
        at('orders')
      );

      expect(findingSentence(finding)).toBe(
        `\`orders.total\` changes from \`${before}\` to \`${after}\`: ${effect}.`
      );
    }
  );

  test('does not take a missing rewrite fact for a rewrite', () => {
    const finding = found('type-changed', 'note', 'name', { before: 'text', after: 'varchar' });

    expect(findingSentence(finding)).toBe(
      '`users.name` changes from `text` to `varchar`: PostgreSQL changes it without rewriting the table.'
    );
  });

  test('tells a table moved and renamed, with its old name from the facts', () => {
    const finding = found(
      'table-moved',
      'warning',
      null,
      {
        beforeNamespace: 'public',
        beforeName: 'users',
        afterNamespace: 'audit',
        afterName: 'people'
      },
      at('people', 'audit')
    );

    expect(findingSentence(finding)).toBe(
      '`users` moves to `audit.people`: code that still uses the old name fails.'
    );
  });

  test('tells a table renamed in another schema with that schema on both names', () => {
    const finding = found('table-renamed', 'warning', null, { before: 'a' }, at('b', 'audit'));

    expect(findingSentence(finding)).toBe(
      '`audit.a` is renamed to `audit.b`: code that still uses the old name fails.'
    );
  });

  test('tells a column renamed in another schema', () => {
    const finding = found(
      'column-renamed',
      'warning',
      'new_name',
      { before: 'old_name' },
      at('events', 'audit')
    );

    expect(findingSentence(finding)).toBe(
      '`audit.events.old_name` is renamed to `audit.events.new_name`: code that still uses the old name fails.'
    );
  });

  test('tells a table with a dot in its name apart from one in another schema', () => {
    const dotted = found('table-dropped', 'danger', null, {}, at('audit.events'));
    const other = found('table-dropped', 'danger', null, {}, at('events', 'audit'));

    expect(findingSentence(dotted)).toBe('`"audit.events"` is dropped: its data is lost.');
    expect(findingSentence(other)).toBe('`audit.events` is dropped: its data is lost.');
    expect(findingSentence(found('table-dropped', 'danger', null, {}, at('c', 'a.b')))).toBe(
      '`"a.b".c` is dropped: its data is lost.'
    );
  });

  test('puts a fact with a backtick or a newline in a code span that holds it', () => {
    const changed = found('type-changed-unknown', 'danger', 'c', {
      before: 'a`b',
      after: 'x\n# y'
    });
    const generated = found('generated-added', 'note', 'c', { expression: '`</details>' });

    expect(findingSentence(changed)).toContain('from ``a`b`` to `x\\n# y`:');
    expect(findingSentence(generated)).toContain('computed from `` `</details> ``:');
  });

  test('puts a name with a backtick in a longer fence', () => {
    const finding = found('column-dropped', 'danger', 'a`b');

    expect(findingSentence(finding)).toBe('``users.a`b`` is dropped: its data is lost.');
  });

  describe('a virtual generated column', () => {
    // The facts of a column replaced, the dropped one virtual and the new one as given
    const replaced = (facts: FindingFacts) =>
      found('column-replaced', 'warning', 'total', {
        before: 'integer',
        after: 'integer',
        virtual: true,
        afterVirtual: true,
        beforeExpression: '(a + 1)',
        afterExpression: '(a + 1)',
        ...facts
      });

    test('tells a column dropped as one that stores no data, so none is lost', () => {
      const dropped = found('column-dropped', 'warning', 'total', {
        type: 'integer',
        virtual: true
      });

      expect(findingSentence(dropped)).toBe(
        '`users.total` is dropped: it stores no data, so none is lost, but code that still reads it fails.'
      );
    });

    test('tells a column dropped and added again the same as one that loses nothing', () => {
      expect(findingSentence(replaced({}))).toBe(
        '`users.total` is dropped and added again the same: it stores no data, so none is lost.'
      );
    });

    test.each<{ name: string; facts: FindingFacts; clause: string }>([
      {
        name: 'a new type',
        facts: { after: 'bigint' },
        clause: ', its type changing from `integer` to `bigint`'
      },
      {
        name: 'a new expression',
        facts: { afterExpression: '(a + 2)' },
        clause: ', computed from `(a + 2)` instead of `(a + 1)`'
      },
      {
        name: 'a stored generated column',
        facts: { afterVirtual: false },
        clause: ', now a stored generated column'
      },
      {
        name: 'a plain column',
        facts: { afterVirtual: false, afterExpression: null },
        clause: ', now a plain column'
      },
      {
        name: 'a new type and a new expression',
        facts: { after: 'bigint', afterExpression: '(a + 2)' },
        clause:
          ', its type changing from `integer` to `bigint`, computed from `(a + 2)` instead of `(a + 1)`'
      }
    ])(
      'tells a column added again as $name as a change in what a read gives',
      ({ facts, clause }) => {
        expect(findingSentence(replaced(facts))).toBe(
          `\`users.total\` is dropped and added again${clause}: it stored no data, so none is lost, but what a read of it gives changes.`
        );
      }
    );

    test('tells a column that stored data and is replaced as before, whatever the new one is', () => {
      const finding = found('column-replaced', 'danger', 'total', {
        before: 'integer',
        after: 'integer',
        virtual: false,
        afterVirtual: true,
        beforeExpression: null,
        afterExpression: '(a + 1)'
      });

      expect(findingSentence(finding)).toBe(
        '`users.total` is dropped and added again: its data is lost.'
      );
    });

    test('names the expression of a NOT NULL added to a generated column', () => {
      const added = found('not-null-added', 'danger', 'total', { expression: '(a + 1)' });
      const notValid = found('not-null-added-not-valid', 'note', 'total', {
        expression: '(a + 1)'
      });

      expect(findingSentence(added)).toBe(
        '`users.total` gets NOT NULL, computed from `(a + 1)`: the migration fails if any row computes NULL.'
      );
      expect(findingSentence(notValid)).toStartWith(
        '`users.total` gets NOT NULL NOT VALID, computed from `(a + 1)`: '
      );
    });

    // A NOT NULL added to a column the migration adds, as against one that exists: told by the
    // finding's own change
    test('tells a NOT NULL on a new column as added, and on an existing one as gotten', () => {
      const newColumn = { changes: [CHANGES['column-added']] };
      const oldColumn = { changes: [CHANGES['column-changed']] };

      // 1. A new column, plain: empty in every row already there, unless the migration fills it
      expect(
        findingSentence({
          ...found('not-null-added', 'danger', 'channel', { expression: null }),
          ...newColumn
        })
      ).toBe(
        '`users.channel` is added as NOT NULL without a default: the migration fails if `users` has any row, unless it fills the column itself.'
      );

      // 2. A new generated column: its rows hold values, so only a NULL computed fails
      expect(
        findingSentence({
          ...found('not-null-added', 'danger', 'total', { expression: '(a + 1)' }),
          ...newColumn
        })
      ).toBe(
        '`users.total` is added as NOT NULL, computed from `(a + 1)`: the migration fails if any row computes NULL.'
      );

      // 3. An existing column, plain and generated
      expect(
        findingSentence({
          ...found('not-null-added', 'danger', 'age', { expression: null }),
          ...oldColumn
        })
      ).toBe('`users.age` gets NOT NULL: the migration fails if any row holds NULL.');
      expect(
        findingSentence({
          ...found('not-null-added', 'danger', 'total', { expression: '(a + 1)' }),
          ...oldColumn
        })
      ).toBe(
        '`users.total` gets NOT NULL, computed from `(a + 1)`: the migration fails if any row computes NULL.'
      );
    });

    test('tells a NOT NULL NOT VALID on a new column as added, with the same effect', () => {
      const newColumn = { changes: [CHANGES['column-added']] };
      const oldColumn = { changes: [CHANGES['column-changed']] };
      const fixture = FINDINGS['not-null-added-not-valid'];

      // 1. A new column, plain and generated
      expect(
        findingSentence({
          ...found('not-null-added-not-valid', 'note', 'channel', { expression: null }),
          ...newColumn
        })
      ).toBe(
        `\`users.channel\` is added as NOT NULL NOT VALID without a default: ${NOT_NULL_NOT_VALID_EFFECT}.`
      );
      expect(
        findingSentence({
          ...found('not-null-added-not-valid', 'note', 'total', { expression: '(a + 1)' }),
          ...newColumn
        })
      ).toBe(
        `\`users.total\` is added as NOT NULL NOT VALID, computed from \`(a + 1)\`: ${NOT_NULL_NOT_VALID_EFFECT}.`
      );

      // 2. An existing column, and a finding read with no changes at all: told as before
      expect(
        findingSentence({
          ...found('not-null-added-not-valid', 'note', 'age', { expression: null }),
          ...oldColumn
        })
      ).toBe(`\`users.age\` gets NOT NULL NOT VALID: ${NOT_NULL_NOT_VALID_EFFECT}.`);
      expect(findingSentence({ ...fixture, changes: [] })).toStartWith(
        '`users.age` gets NOT NULL NOT VALID: '
      );
    });

    test('tells a type change as a note when no read can fail', () => {
      const finding = found('type-changed', 'note', 'total', {
        before: 'integer',
        after: 'bigint',
        rewrites: false,
        canLoseData: false,
        virtual: true,
        readsCanFail: false
      });

      expect(findingSentence(finding)).toBe(
        "`users.total`'s type changes from `integer` to `bigint`: it stores no data, so nothing is rewritten or lost."
      );
    });

    test('tells a type change as a warning when a read can fail', () => {
      const finding = found('type-changed', 'warning', 'total', {
        before: 'bigint',
        after: 'smallint',
        rewrites: false,
        canLoseData: false,
        virtual: true,
        readsCanFail: true
      });

      expect(findingSentence(finding)).toBe(
        "`users.total`'s type changes from `bigint` to `smallint`: it stores no data, so nothing is rewritten or lost, but a read of it fails where a row computes a value the new type cannot hold."
      );
    });

    test('tells a type change of a NOT NULL virtual column as failing on a write too', () => {
      const finding = found('type-changed', 'warning', 'total', {
        before: 'bigint',
        after: 'smallint',
        rewrites: false,
        canLoseData: false,
        virtual: true,
        readsCanFail: true,
        notNull: true
      });

      expect(findingSentence(finding)).toBe(
        "`users.total`'s type changes from `bigint` to `smallint`: it stores no data, so nothing is rewritten or lost, but a read of it fails where a row computes a value the new type cannot hold; as it is NOT NULL, an insert or update of such a row fails too."
      );
    });

    test('tells an expression changed on a NOT NULL column as a migration that can fail', () => {
      const finding = found('generated-changed', 'warning', 'total', {
        before: '(a + b)',
        after: '(a * b)',
        notNull: true
      });

      expect(findingSentence(finding)).toBe(
        '`users.total` changes its expression from `(a + b)` to `(a * b)`: it stores no data, so nothing is rewritten, and every read gives the new value at once; as it is NOT NULL, the migration fails if a row computes NULL.'
      );
    });

    test('tells a generated column that was virtual as one that stored no values', () => {
      const finding = found('generated-removed', 'note', 'total', {
        expression: '(a + 1)',
        virtual: true
      });

      expect(findingSentence(finding)).toBe(
        '`users.total` is no longer generated from `(a + 1)`: it was virtual and stored no values.'
      );
    });
  });

  describe('a constraint added', () => {
    test('tells a primary key', () => {
      expect(addedSentence('primary-key')).toBe(
        'Primary key `x` on `users` is added: the migration fails if a row holds NULL or two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built. If the columns were not already NOT NULL, reads and writes also wait while the table is scanned for NULLs.'
      );
    });

    test('tells a unique constraint', () => {
      expect(addedSentence('unique')).toBe(
        'Unique constraint `x` on `users` is added: the migration fails if two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built.'
      );
    });

    test('tells a foreign key, naming the table it points at', () => {
      const sentence = addedSentence('foreign-key', {
        referencesNamespace: 'audit',
        referencesName: 'teams'
      });

      expect(sentence).toBe(
        'Foreign key `x` on `users` is added: the migration fails if a row points at no row of `audit.teams`. Unless it was added NOT VALID and validated after, writes to both tables wait while the rows are checked.'
      );
    });

    test('tells a check constraint', () => {
      expect(addedSentence('check')).toBe(
        'Check constraint `x` on `users` is added: the migration fails if a row breaks it. Unless it was added NOT VALID and validated after, reads and writes of `users` wait while the rows are checked.'
      );
    });

    test('tells an exclusion constraint', () => {
      expect(addedSentence('exclusion')).toBe(
        'Exclusion constraint `x` on `users` is added: the migration fails if two rows conflict, and reads and writes of `users` wait while its index is built.'
      );
    });

    test('tells a kind it does not know in general words', () => {
      expect(addedSentence('trigger')).toBe(
        'Constraint `x` on `users` is added: the migration fails if a row breaks it.'
      );
    });
  });

  describe('a constraint added over only new columns', () => {
    test('tells a unique constraint, with the wait for its index', () => {
      const finding = foundConstraint(
        'constraint-added-on-new-columns',
        'note',
        { kind: 'unique' },
        'x'
      );

      expect(findingSentence(finding)).toBe(
        'Unique constraint `x` on `users` is added over only new columns: two rows can share a value only if the migration fills them first. If it was not added from an index built CONCURRENTLY, reads and writes of `users` wait until its index is built.'
      );
    });

    test('tells a foreign key, with the scan of the table', () => {
      const finding = foundConstraint(
        'constraint-added-on-new-columns',
        'note',
        { kind: 'foreign-key', referencesNamespace: 'public', referencesName: 'teams' },
        'x'
      );

      expect(findingSentence(finding)).toBe(
        'Foreign key `x` on `users` is added over only new columns: a row can break it only if the migration fills them first. Unless it was added NOT VALID and validated after, writes to both tables wait while `users` is scanned.'
      );
    });
  });

  describe('a constraint whose deferral changes', () => {
    // The deferral finding of a constraint of a kind, with the flags before and after
    const deferral = (
      kind: string,
      flags: [
        deferrableBefore: boolean,
        deferredBefore: boolean,
        deferrableAfter: boolean,
        deferredAfter: boolean
      ]
    ): string => {
      const [deferrableBefore, deferredBefore, deferrableAfter, deferredAfter] = flags;
      return findingSentence(
        foundConstraint('constraint-deferral-changed', 'note', {
          kind,
          before: 'B',
          after: 'A',
          deferrableBefore,
          deferrableAfter,
          deferredBefore,
          deferredAfter
        })
      );
    };

    test.each(['unique', 'primary-key', 'exclusion'].map((kind) => ({ kind })))(
      'tells a $kind made deferrable as losing INSERT ... ON CONFLICT DO UPDATE',
      ({ kind }) => {
        expect(deferral(kind, [false, false, true, false])).toEndWith(
          'becomes DEFERRABLE: it can be checked at commit, and INSERT ... ON CONFLICT DO UPDATE, or one naming it, fails.'
        );
      }
    );

    test('tells a foreign key made deferrable with no word of ON CONFLICT', () => {
      expect(deferral('foreign-key', [false, false, true, true])).toBe(
        'Foreign key `c` on `users` becomes DEFERRABLE: it can be checked at commit, not at each statement.'
      );
    });

    test('tells a constraint no longer deferrable as checked at the statement', () => {
      expect(deferral('unique', [true, false, false, false])).toBe(
        'Unique constraint `c` on `users` is no longer deferrable: a transaction that relied on checking it at commit fails at the statement.'
      );
    });

    test('tells a constraint made initially deferred as checked at commit', () => {
      expect(deferral('unique', [true, false, true, true])).toBe(
        'Unique constraint `c` on `users` is now checked at commit, not at each statement: a violation shows up at commit.'
      );
    });

    test('tells a constraint made initially immediate as checked at each statement', () => {
      expect(deferral('foreign-key', [true, true, true, false])).toBe(
        'Foreign key `c` on `users` is now checked at each statement, not at commit: a transaction that relied on the later check fails at the statement.'
      );
    });

    test('shows both printed definitions for a record that holds no flags', () => {
      const finding = foundConstraint('constraint-deferral-changed', 'note', {
        kind: 'unique',
        before: 'UNIQUE (a) DEFERRABLE',
        after: 'UNIQUE (a) DEFERRABLE INITIALLY DEFERRED'
      });

      expect(findingSentence(finding)).toBe(
        'Unique constraint `c` on `users` changes when it is checked, from `UNIQUE (a) DEFERRABLE` to `UNIQUE (a) DEFERRABLE INITIALLY DEFERRED`.'
      );
    });
  });

  describe('a partition with a very long bound', () => {
    // A list bound with far more values than a sentence can carry
    const long = `FOR VALUES IN (${'1, '.repeat(400)}1)`;
    const events = at('events_2026');
    const parent = { parentNamespace: 'public', parentName: 'events' };

    test('cuts the bound of an attached partition, in the sentence but not in the facts', () => {
      const finding = found(
        'partition-attached',
        'warning',
        null,
        { ...parent, bound: long },
        events
      );
      const sentence = findingSentence(finding);

      expect(sentence).toContain(`\`${long.slice(0, 300)}…\``);
      expect(sentence.length).toBeLessThan(900);
      expect(finding.facts.bound).toBe(long);
    });

    test('cuts both bounds of a partition whose bounds change', () => {
      const finding = found(
        'partition-bound-changed',
        'warning',
        null,
        { ...parent, before: long, after: `${long} ` },
        events
      );
      const sentence = findingSentence(finding);

      expect(sentence.match(/…`/g)).toHaveLength(2);
      expect(sentence.length).toBeLessThan(1000);
    });
  });

  describe('an index added', () => {
    test('is told as a unique index when its fact says it is unique, and as an index else', () => {
      const unique = foundIndex('index-added', 'note', { unique: true });
      const plain = foundIndex('index-added', 'note', { unique: false });
      const old = foundIndex('index-added', 'note', {});

      expect(findingSentence(unique)).toStartWith('Unique index `i` on `users` is added:');
      expect(findingSentence(plain)).toStartWith('Index `i` on `users` is added:');
      expect(findingSentence(old)).toStartWith('Index `i` on `users` is added:');
    });
  });

  describe('a constraint that is NOT ENFORCED', () => {
    // The facts of a foreign key from `users` to `audit.teams`
    const key = {
      kind: 'foreign-key',
      referencesNamespace: 'audit',
      referencesName: 'teams'
    };

    test('tells a foreign key added NOT ENFORCED by its kind', () => {
      const finding = foundConstraint('constraint-added-not-enforced', 'note', key);

      expect(findingSentence(finding)).toBe(
        'Foreign key `c` on `users` is added NOT ENFORCED: no row, new or old, is checked against it.'
      );
    });

    test('names the measured locks of a foreign key turned NOT ENFORCED, as a condition', () => {
      const finding = foundConstraint('constraint-not-enforced', 'note', key);

      expect(findingSentence(finding)).toBe(
        'Foreign key `c` on `users` becomes NOT ENFORCED: the database no longer checks any row against it. If written as ALTER CONSTRAINT, it takes ACCESS EXCLUSIVE on both `users` and `audit.teams` for a moment, with no scan.'
      );
    });

    test('names the measured locks of a foreign key enforced again, as a condition', () => {
      const finding = foundConstraint('constraint-enforced', 'warning', key);

      expect(findingSentence(finding)).toBe(
        'Foreign key `c` on `users` is enforced again: PostgreSQL checks every row, and the migration fails if one breaks it. If written as ALTER CONSTRAINT, it takes SHARE ROW EXCLUSIVE on both `users` and `audit.teams` while it checks, and ACCESS EXCLUSIVE on `users`, which holds the key.'
      );
    });

    test('says that new rows are checked again of one that was NOT ENFORCED and is NOT VALID', () => {
      const finding = foundConstraint('constraint-not-valid', 'note', {
        kind: 'check',
        wasNotEnforced: true
      });

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` is enforced again, but NOT VALID: new rows are checked again, and the rows already there are not.'
      );
    });

    test('keeps the words of NOT VALID for a record that holds no `wasNotEnforced`', () => {
      const finding = foundConstraint('constraint-not-valid', 'note', { kind: 'check' });

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` becomes NOT VALID: the rows already there are no longer known to hold it.'
      );
    });
  });

  describe('a constraint replaced', () => {
    // The facts of a check replaced, validated or not
    const facts = (
      validated: boolean,
      after: string,
      fields = 'check,definition',
      enforced = true
    ) => ({
      kind: 'check',
      before: 'CHECK ((a > 0))',
      after,
      validated,
      enforced,
      fields
    });

    test('says no row at all is checked when the new rule is NOT ENFORCED', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'note',
        facts(false, 'CHECK ((a > 1)) NOT ENFORCED', 'check,definition,enforced', false)
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes from `CHECK ((a > 0))` to `CHECK ((a > 1)) NOT ENFORCED`: no row, new or old, is checked against the new rule.'
      );
    });

    test('tells a rule replaced by a NOT ENFORCED one by its cause when the forms print alike', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'note',
        facts(false, 'CHECK ((a > 0))', 'check', false)
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes, because its check expression changes, and it is NOT ENFORCED: no row, new or old, is checked against the new rule.'
      );
    });

    test('tells a record from before `enforced` was a fact, with `validated` false, as NOT VALID', () => {
      const old = {
        kind: 'check',
        before: 'CHECK ((a > 0))',
        after: 'CHECK ((a > 1)) NOT VALID',
        validated: false,
        fields: 'check,definition'
      };
      const finding = foundConstraint('constraint-replaced', 'note', old);

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes from `CHECK ((a > 0))` to `CHECK ((a > 1)) NOT VALID`: the rows already there are not checked against the new rule.'
      );
    });

    test('warns of a failing row when the new rule is validated', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'warning',
        facts(true, 'CHECK ((a > 1))')
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes from `CHECK ((a > 0))` to `CHECK ((a > 1))`: the migration fails if a row breaks the new rule.'
      );
    });

    test('says the rows already there are not checked when the new rule is NOT VALID', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'note',
        facts(false, 'CHECK ((a > 1)) NOT VALID')
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes from `CHECK ((a > 0))` to `CHECK ((a > 1)) NOT VALID`: the rows already there are not checked against the new rule.'
      );
    });

    test('tells the cause instead of two equal printed forms', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'warning',
        facts(true, 'CHECK ((a > 0))', 'check')
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes, because its check expression changes: the migration fails if a row breaks the new rule.'
      );
    });

    test('tells several causes together, as the words of a change do', () => {
      const finding = foundConstraint(
        'constraint-replaced',
        'warning',
        facts(true, 'CHECK ((a > 0))', 'columns,references')
      );

      expect(findingSentence(finding)).toBe(
        'Check constraint `c` on `users` changes, because a column it uses is another one of the same name; the table or column it points at is another one of the same name: the migration fails if a row breaks the new rule.'
      );
    });

    // Each kind with the rule it changes to, and the sentence it is told as, which holds no recipe
    const KINDS = [
      {
        kind: 'check',
        after: 'CHECK ((a > 1))',
        sentence:
          'Check constraint `c` on `users` changes from `CHECK ((a > 0))` to `CHECK ((a > 1))`: the migration fails if a row breaks the new rule.'
      },
      {
        kind: 'foreign-key',
        after: 'FOREIGN KEY (b) REFERENCES t(id)',
        sentence:
          'Foreign key `c` on `users` changes from `CHECK ((a > 0))` to `FOREIGN KEY (b) REFERENCES t(id)`: the migration fails if a row breaks the new rule.'
      },
      {
        kind: 'primary-key',
        after: 'PRIMARY KEY (b)',
        sentence:
          'Primary key `c` on `users` changes from `CHECK ((a > 0))` to `PRIMARY KEY (b)`: the migration fails if a row breaks the new rule.'
      }
    ];

    test.each(KINDS)('tells a $kind with no recipe', ({ kind, after, sentence }) => {
      const finding = foundConstraint('constraint-replaced', 'warning', {
        ...facts(true, after),
        kind
      });

      expect(findingSentence(finding)).toBe(sentence);
    });

    test('cuts a definition above the cap, in the sentence but not in the facts', () => {
      const long = `CHECK ((a IN (${'1, '.repeat(200)}1)))`;
      const finding = foundConstraint('constraint-replaced', 'warning', facts(true, long));
      const sentence = findingSentence(finding);

      expect(sentence).toContain(`\`${long.slice(0, 300)}…\``);
      expect(sentence.length).toBeLessThan(900);
      expect(finding.facts.after).toBe(long);
    });

    test('tells the cause of a NOT VALID rule, and the stored form where no cause is named', () => {
      const cause = foundConstraint(
        'constraint-replaced',
        'note',
        facts(false, 'CHECK ((a > 0))', 'onDelete')
      );
      const bare = foundConstraint(
        'constraint-replaced',
        'warning',
        facts(true, 'CHECK ((a > 0))', 'definition')
      );

      expect(findingSentence(cause)).toBe(
        'Check constraint `c` on `users` changes, because its ON DELETE action changes, and it is NOT VALID: the rows already there are not checked against the new rule.'
      );
      expect(findingSentence(bare)).toBe(
        'Check constraint `c` on `users` changes, because its stored form changes: the migration fails if a row breaks the new rule.'
      );
    });
  });

  describe('a check PostgreSQL re-wrote for its column type', () => {
    // The facts of a retyped check, with the later form given
    const facts = (after: string) => ({
      kind: 'check',
      before: 'CHECK ((total >= (0)::numeric))',
      after
    });

    test('says both forms and that bfloo cannot tell whether the migration edited it', () => {
      const finding = foundConstraint(
        'constraint-retyped',
        'note',
        facts('CHECK (((total)::numeric >= (0)::numeric))')
      );

      expect(findingSentence(finding)).toBe(
        "Check constraint `c` on `users` changes from `CHECK ((total >= (0)::numeric))` to `CHECK (((total)::numeric >= (0)::numeric))`: PostgreSQL re-writes a check when its column's type changes. bfloo cannot tell whether the migration edited it too."
      );
    });

    test('cuts a definition above the cap, in the sentence but not in the facts', () => {
      const long = `CHECK ((a IN (${'1, '.repeat(200)}1)))`;
      const finding = foundConstraint('constraint-retyped', 'note', facts(long));
      const sentence = findingSentence(finding);

      expect(sentence).toContain(`\`${long.slice(0, 300)}…\``);
      expect(sentence.length).toBeLessThan(900);
      expect(finding.facts.after).toBe(long);
    });
  });

  describe('an index replaced', () => {
    test('tells a unique one with what the new rule does to the rows', () => {
      const finding = foundIndex('index-replaced', 'warning', {
        before: 'CREATE INDEX i ON public.users USING btree (a)',
        after: 'CREATE UNIQUE INDEX i ON public.users USING btree (a)',
        unique: true,
        uniqueBefore: false,
        fields: 'unique,definition'
      });

      expect(findingSentence(finding)).toBe(
        'Unique index `i` on `users` changes from `CREATE INDEX i ON public.users USING btree (a)` to `CREATE UNIQUE INDEX i ON public.users USING btree (a)`: the migration fails if two rows share a value under the new one.'
      );
    });

    test.each(['columns', 'includes', 'expressions', 'predicate', 'expressions,valid'])(
      'tells an equal printed form as over another column of the same name: %s',
      (fields) => {
        const finding = foundIndex('index-replaced', 'note', {
          before: 'CREATE INDEX i ON public.users USING btree (a)',
          after: 'CREATE INDEX i ON public.users USING btree (a)',
          unique: false,
          uniqueBefore: false,
          fields
        });

        expect(findingSentence(finding)).toBe(
          'Index `i` on `users` changes, because a column it uses is another one of the same name: if it is not built CONCURRENTLY, writes to `users` wait until it is done.'
        );
      }
    );

    test('tells an equal printed form with no column changed as a change of its stored form', () => {
      const printed = 'CREATE INDEX i ON public.users USING btree (a)';
      const facts = { before: printed, after: printed, unique: false, uniqueBefore: false };
      const finding = foundIndex('index-replaced', 'note', { ...facts, fields: 'definition' });

      expect(findingSentence(finding)).toContain('because its stored form changes');
    });

    test('tells a unique index with an equal printed form as its cause and the rule', () => {
      const printed = 'CREATE UNIQUE INDEX i ON public.users USING btree (a)';
      const finding = foundIndex('index-replaced', 'warning', {
        before: printed,
        after: printed,
        unique: true,
        uniqueBefore: true,
        fields: 'columns'
      });

      expect(findingSentence(finding)).toBe(
        'Unique index `i` on `users` changes, because a column it uses is another one of the same name: the migration fails if two rows share a value under the new one.'
      );
    });

    test('tells a unique index made non-unique as no longer refusing a shared value', () => {
      const finding = foundIndex('index-replaced', 'warning', {
        before: 'CREATE UNIQUE INDEX i ON public.users USING btree (a)',
        after: 'CREATE INDEX i ON public.users USING btree (a)',
        unique: false,
        uniqueBefore: true,
        fields: 'unique,definition'
      });

      expect(findingSentence(finding)).toBe(
        'Unique index `i` on `users` changes from `CREATE UNIQUE INDEX i ON public.users USING btree (a)` to `CREATE INDEX i ON public.users USING btree (a)`: the database no longer refuses rows that share a value.'
      );
    });

    test('cuts a definition above the cap, in the sentence but not in the facts', () => {
      const long = `CREATE INDEX i ON public.users USING btree (${'a, '.repeat(200)}a)`;
      const finding = foundIndex('index-replaced', 'note', {
        before: 'CREATE INDEX i ON public.users USING btree (a)',
        after: long,
        unique: false,
        uniqueBefore: false,
        fields: 'columns'
      });

      expect(findingSentence(finding)).toContain(`\`${long.slice(0, 300)}…\``);
      expect(finding.facts.after).toBe(long);
    });
  });

  test('puts names and definitions that need it in code spans, in constraint and index words', () => {
    const constraint = foundConstraint(
      'constraint-removed',
      'warning',
      { kind: 'check', definition: 'x' },
      'a`b',
      at('my table', 'we.ird')
    );
    const index = foundIndex('index-removed', 'note', {}, 'i.d', at('events', 'audit'));

    expect(findingSentence(constraint)).toBe(
      'Check constraint ``a`b`` on `"we.ird".my table` is removed: the database no longer enforces it.'
    );
    expect(findingSentence(index)).toBe(
      'Index `i.d` on `audit.events` is removed: queries that used it may get slower.'
    );
  });

  test('puts a definition with a backtick in a code span that holds it', () => {
    const finding = foundConstraint('constraint-replaced', 'warning', {
      kind: 'check',
      before: "CHECK ((a <> 'x`y'))",
      after: "CHECK ((a <> 'z`'))",
      validated: true,
      fields: 'check,definition'
    });

    expect(findingSentence(finding)).toContain(
      "from ``CHECK ((a <> 'x`y'))`` to ``CHECK ((a <> 'z`'))``:"
    );
  });
});

describe('findingSentence, a finding with partitions', () => {
  // `count` partitions of `orders`, `orders_1` on
  const some = (count: number) =>
    Array.from({ length: count }, (_, index) => at(`orders_${index + 1}`));

  test('says a table dropped with its partitions, and the singular for one', () => {
    const table = at('orders');
    const six = { ...found('table-dropped', 'danger', null, {}, table), partitions: some(6) };
    const one = { ...found('table-dropped', 'danger', null, {}, table), partitions: some(1) };

    expect(findingSentence(six)).toBe(
      '`orders` is dropped with its 6 partitions: its data is lost.'
    );
    expect(findingSentence(one)).toBe(
      '`orders` is dropped with its 1 partition: its data is lost.'
    );
  });

  test('adds the partitions, three by name, after any other finding’s sentence', () => {
    const dropped = (partitions: ReturnType<typeof some>) => ({
      ...found('column-dropped', 'danger', 'payload', {}, at('orders')),
      partitions
    });

    expect(findingSentence(dropped(some(3)))).toBe(
      '`orders.payload` is dropped: its data is lost. Also in its 3 partitions: `orders_1`, `orders_2` and `orders_3`.'
    );
    expect(findingSentence(dropped(some(7)))).toBe(
      '`orders.payload` is dropped: its data is lost. Also in its 7 partitions: `orders_1`, `orders_2`, `orders_3` and 4 more.'
    );
  });

  test('adds the partitions to a constraint’s and an index’s sentence, and keeps a schema', () => {
    const partitions = [at('a'), at('b', 'archive')];
    const check = {
      ...foundConstraint('constraint-added', 'note', { kind: 'check' }, 'c', at('orders')),
      partitions
    };
    const index = { ...foundIndex('index-removed', 'note', {}, 'i', at('orders')), partitions };

    expect(findingSentence(check)).toEndWith(' Also in its 2 partitions: `a` and `archive.b`.');
    expect(findingSentence(index)).toEndWith(' Also in its 2 partitions: `a` and `archive.b`.');
  });
});
