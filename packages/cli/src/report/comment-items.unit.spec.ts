// `commentItems`: the groups the comment lists, in their order, each item by the config's order
// of its schema and then as the diff gives it; the changes a finding takes in are no item of their
// own; a finding's code is a link, and under an accepted danger is the line that says who accepted
// it and why

import { describe, expect, test } from 'bun:test';

import { type Accepting, acceptingOf, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { dangerSignature } from '../acceptance/rules.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
import {
  at,
  CHANGES,
  column,
  FINDINGS,
  found,
  indexOf,
  recordChangeFor,
  recordOf
} from '../review/review.fixtures.ts';
import type { RecordFinding, ReviewRecord } from '../review/types.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';
import { commentItems } from './comment-items.ts';
import { COMMENT_GROUP_ORDER, COMMENT_GROUPS } from './constants.ts';

// The link a finding's code is, to its section of the findings page
function chip(code: string): string {
  return `[\`${code}\`](${FINDINGS_DOCS}#${code})`;
}

// A record of the findings against the entries of a file, as `bfloo review` builds it, and what the
// run tells of the accepted dangers
function reviewed(
  findings: Finding[],
  entries: AcceptedDanger[],
  options: { earlier?: number[]; database?: string; removed?: boolean } = {}
): { record: ReviewRecord; accepting: Accepting } {
  const { accepted, accepting } = acceptingOf({
    file: {
      entries,
      ...(options.removed === true ? { withdrawn: entries.map(dangerSignature) } : {}),
      earlier: entries
        .filter(({ line }) => (options.earlier ?? []).includes(line))
        .map(dangerSignature),
      path: 'bfloo/accepted-dangers.yaml',
      shown: 'bfloo/accepted-dangers.yaml'
    },
    findings,
    ...(options.database === undefined
      ? {}
      : { database: options.database, entryDatabase: options.database })
  });
  return { record: recordOf({ findings, accepted }), accepting };
}

// A column dropped in a schema, and the change that drops it
function dropping(table: string, schema: string, name: string): Finding {
  return found(
    'column-dropped',
    'danger',
    name,
    { type: 'text', virtual: false },
    at(table, schema)
  );
}

describe('commentItems', () => {
  test('makes no group for a record with no finding and no change', () => {
    expect(commentItems(recordOf(), NO_ACCEPTING)).toEqual([]);
  });

  test('puts each finding in the group of its severity and each change in the group of its sign', () => {
    const record = recordOf({
      findings: [FINDINGS['table-dropped'], FINDINGS['table-renamed'], FINDINGS['default-removed']],
      changes: [CHANGES['table-added'], CHANGES['column-removed'], CHANGES['column-renamed']]
    });

    expect(
      commentItems(record, NO_ACCEPTING).map(({ group, items }) => [group, items.length])
    ).toEqual([
      ['danger', 1],
      ['warning', 1],
      ['note', 1],
      ['removed', 1],
      ['changed', 1],
      ['added', 1]
    ]);
  });

  test('leaves out a group with no item', () => {
    const record = recordOf({ changes: [CHANGES['table-added']] });

    expect(commentItems(record, NO_ACCEPTING).map(({ group }) => group)).toEqual(['added']);
  });

  test('writes a finding’s item as its words and its code as a link to its section', () => {
    const [danger] = commentItems(
      recordOf({
        findings: [{ ...FINDINGS['column-dropped'], changes: [CHANGES['column-removed']] }]
      }),
      NO_ACCEPTING
    );

    expect(danger?.items).toEqual([
      {
        schema: 'public',
        text: `Column **\`users.email\`** dropped: its data is lost. ${chip('column-dropped')}`,
        notes: [],
        finding: expect.objectContaining({ code: 'column-dropped' }),
        changes: [expect.objectContaining({ type: 'column-removed' })]
      }
    ]);
  });

  test('writes a change’s item as its words alone, with no code, and the change it stands for', () => {
    const [added] = commentItems(recordOf({ changes: [CHANGES['table-added']] }), NO_ACCEPTING);

    expect(added?.items).toEqual([
      {
        schema: 'public',
        text: 'Table **`users`** added.',
        notes: [],
        changes: [expect.objectContaining({ type: 'table-added' })]
      }
    ]);
  });

  test('tells a partition added or removed as a partition of its parent', () => {
    const record = recordOf({
      changes: [
        {
          type: 'table-added',
          table: at('ticks_2026_11'),
          tableKind: 'table',
          parent: at('ticks')
        },
        {
          type: 'table-removed',
          table: at('ticks_2026_10'),
          tableKind: 'table',
          parent: at('ticks')
        }
      ]
    });

    expect(
      commentItems(record, NO_ACCEPTING).flatMap(({ items }) => items.map(({ text }) => text))
    ).toEqual([
      'Partition **`ticks_2026_10`** of `ticks` removed.',
      'Partition **`ticks_2026_11`** of `ticks` added.'
    ]);
  });

  test('puts a finding’s changes on its item, the ones it takes in among them', () => {
    const index: Change = {
      type: 'index-removed',
      table: at('users'),
      index: indexOf('users_email_idx', 'CREATE INDEX users_email_idx ON users (email)')
    };
    const record = recordOf({
      findings: [{ ...FINDINGS['column-dropped'], changes: [CHANGES['column-removed'], index] }],
      changes: [CHANGES['column-removed'], index]
    });
    const [danger] = commentItems(record, NO_ACCEPTING);

    expect(danger?.items[0]?.changes.map(({ type }) => type)).toEqual([
      'column-removed',
      'index-removed'
    ]);
  });

  test('takes no plain item for a change a finding takes in', () => {
    const index: Change = {
      type: 'index-removed',
      table: at('users'),
      index: indexOf('users_email_idx', 'CREATE INDEX users_email_idx ON users (email)')
    };
    const record = recordOf({
      findings: [{ ...FINDINGS['column-dropped'], changes: [CHANGES['column-removed'], index] }],
      changes: [CHANGES['column-removed'], index, CHANGES['table-added']]
    });
    const groups = commentItems(record, NO_ACCEPTING);

    expect(groups.map(({ group }) => group)).toEqual(['danger', 'added']);
    expect(groups[0]?.items[0]?.text).toContain('dropped, with its index `users_email_idx`:');
  });

  test('tells a change two findings do not take in even when another change is equal in words', () => {
    const record = recordOf({
      findings: [{ ...FINDINGS['column-dropped'], changes: [CHANGES['column-removed']] }],
      changes: [
        CHANGES['column-removed'],
        { type: 'column-removed', table: at('other'), column: column('email', 'text') }
      ]
    });
    const groups = commentItems(record, NO_ACCEPTING);

    expect(groups.map(({ group }) => group)).toEqual(['danger', 'removed']);
    expect(groups[1]?.items[0]?.text).toBe('Column **`other.email`** removed.');
  });

  test('lists the schemas in the config’s order and the diff’s order inside each', () => {
    const record = recordOf({
      schemas: { compared: ['ref', 'market', 'trading'], notCompared: [], notFound: [] },
      findings: [
        dropping('orders', 'trading', 'a'),
        dropping('candles', 'market', 'b'),
        dropping('orders', 'trading', 'c'),
        dropping('sides', 'ref', 'd')
      ]
    });
    const [danger] = commentItems(record, NO_ACCEPTING);

    expect(danger?.items.map(({ schema, text }) => [schema, text.split(' ')[1]])).toEqual([
      ['ref', '**`sides.d`**'],
      ['market', '**`candles.b`**'],
      ['trading', '**`orders.a`**'],
      ['trading', '**`orders.c`**']
    ]);
  });

  test('puts a schema the config does not list after the listed ones, in the order it is first met', () => {
    const record = recordOf({
      schemas: { compared: ['b', 'a'], notCompared: [], notFound: [] },
      findings: [
        dropping('t', 'z', 'c'),
        dropping('t', 'a', 'c'),
        dropping('t', 'y', 'c'),
        dropping('t', 'b', 'c')
      ]
    });
    const [danger] = commentItems(record, NO_ACCEPTING);

    expect(danger?.items.map(({ schema }) => schema)).toEqual(['b', 'a', 'z', 'y']);
  });

  test('keeps the diff’s order of the findings of one severity in one schema', () => {
    const record = recordOf({
      findings: [
        FINDINGS['table-dropped'],
        FINDINGS['column-dropped'],
        FINDINGS['type-changed-unknown']
      ]
    });
    const [danger] = commentItems(record, NO_ACCEPTING);

    expect(danger?.items.map(({ finding }) => finding?.code)).toEqual([
      'table-dropped',
      'column-dropped',
      'type-changed-unknown'
    ]);
  });

  describe('a finding that holds for partitions', () => {
    test('gives a table dropped with its partitions one item and none for a partition’s removal', () => {
      const events = at('events');
      const partitions = [
        at('events_2026'),
        at('events_2027'),
        at('events_2028'),
        at('events_2029')
      ];
      const removals: Change[] = [
        { type: 'table-removed', table: events, tableKind: 'partitioned' },
        ...partitions.map((table): Change => ({
          type: 'table-removed',
          table,
          tableKind: 'table',
          parent: events
        }))
      ];
      const host = {
        ...found('table-dropped', 'danger', null, {}, events),
        changes: removals,
        partitions
      };
      const groups = commentItems(recordOf({ findings: [host], changes: removals }), NO_ACCEPTING);

      expect(groups.map(({ group }) => group)).toEqual(['danger']);
      expect(groups[0]?.items).toHaveLength(1);
      expect(groups[0]?.items[0]?.text).toStartWith(
        'Table **`events`** dropped with its 4 partitions: its data is lost. '
      );
      expect(groups[0]?.items[0]?.notes).toEqual([
        '`events_2026`, `events_2027`, `events_2028` and 1 more'
      ]);
    });

    test('says the partitions first, before the accepted line and a near miss', () => {
      const partitions = [at('orders_eu'), at('orders_us')];
      const finding = { ...DANGERS['column-dropped'], partitions };
      const accepted = reviewed([finding], [entryFor('column-dropped')]);
      const near = reviewed(
        [finding],
        [{ ...entryFor('column-dropped', { keys: { column: 'nikname' } }), line: 7 }]
      );

      expect(commentItems(accepted.record, accepted.accepting)[0]?.items[0]?.notes).toEqual([
        'also in its 2 partitions: `orders_eu` and `orders_us`',
        expect.stringMatching(/^Accepted in /)
      ]);
      expect(commentItems(near.record, near.accepting)[0]?.items[0]?.notes).toEqual([
        'also in its 2 partitions: `orders_eu` and `orders_us`',
        "`bfloo/accepted-dangers.yaml:7` names '`nikname`': did you mean `nickname`?"
      ]);
    });
  });

  describe('a danger the file accepts', () => {
    test('keeps its place in the group and says where its entry is and why, under it', () => {
      const { record, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped'), reason: 'The notes moved to order_notes.' }]
      );
      const [danger] = commentItems(record, accepting);

      expect(danger?.items[0]?.notes).toEqual([
        'Accepted in `bfloo/accepted-dangers.yaml` line 5: “The notes moved to order\\_notes.”'
      ]);
    });

    test('says an entry from before the pull request accepted it, with the entry’s place', () => {
      const { record, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped'), reason: 'Unused.' }],
        { earlier: [5] }
      );
      const [danger] = commentItems(record, accepting);

      expect(danger?.items[0]?.notes).toEqual([
        'Accepted earlier, by an entry from before this pull request (`bfloo/accepted-dangers.yaml` line 5): “Unused.”'
      ]);
    });

    test('shows a reason with Markdown, a mention and a new line in it inert, on one line', () => {
      const { record, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped'), reason: '# Big\n**bold** @octocat <img src=x>' }]
      );
      const [note] = commentItems(record, accepting)[0]?.items[0]?.notes ?? [];

      expect(note).toBe(
        'Accepted in `bfloo/accepted-dangers.yaml` line 5: “`#` Big \\*\\*bold\\*\\* `@octocat` \\<img src=x\\>”'
      );
    });

    test('says a danger the option accepted, in the option’s own words', () => {
      const made = recordOf({ findings: [FINDINGS['column-dropped']] });
      const record: ReviewRecord = {
        ...made,
        findings: made.findings.map((finding): RecordFinding => ({
          ...finding,
          accepted: { by: 'flag' }
        })),
        counts: { ...made.counts, accepted: 1 }
      };

      expect(commentItems(record, NO_ACCEPTING)[0]?.items[0]?.notes).toEqual([
        'Accepted by `--accept-danger`'
      ]);
    });

    test('says no line for a danger nothing accepts', () => {
      const { record, accepting } = reviewed([DANGERS['column-dropped']], []);

      expect(commentItems(record, accepting)[0]?.items[0]?.notes).toEqual([]);
    });
  });

  describe('a danger an entry nearly names, or names for another database', () => {
    test('says the near miss under the item in the terminal’s words, every name in a code span', () => {
      const { record, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped', { keys: { column: 'nikname' } }), line: 7 }]
      );

      expect(commentItems(record, accepting)[0]?.items[0]?.notes).toEqual([
        "`bfloo/accepted-dangers.yaml:7` names '`nikname`': did you mean `nickname`?"
      ]);
    });

    test('says an entry for another database under the item, with the database the run is on', () => {
      const entry = { ...entryFor('column-dropped', { database: 'analytics' }), line: 7 };
      const without = reviewed([DANGERS['column-dropped']], [entry]);
      const named = reviewed([DANGERS['column-dropped']], [entry], { database: 'main' });

      expect(commentItems(without.record, without.accepting)[0]?.items[0]?.notes).toEqual([
        '`bfloo/accepted-dangers.yaml:7` accepts this for the database `analytics`; this run named no database (`--db`)'
      ]);
      expect(commentItems(named.record, named.accepting)[0]?.items[0]?.notes).toEqual([
        '`bfloo/accepted-dangers.yaml:7` accepts this for the database `analytics`; this run checks `main`'
      ]);
    });

    test('says an entry the base branch has removed names the danger and accepts nothing', () => {
      const entry = { ...entryFor('column-dropped'), line: 7 };
      const { record, accepting } = reviewed([DANGERS['column-dropped']], [entry], {
        earlier: [7],
        removed: true
      });

      expect(record.findings[0]?.accepted).toBeNull();
      expect(commentItems(record, accepting)[0]?.items[0]?.notes).toEqual([
        '`bfloo/accepted-dangers.yaml:7` names this, but the base branch has removed that entry: update this branch from the base, and keep the entry only if this danger is meant'
      ]);
    });

    test('says neither for a danger that was accepted, nor for an entry that names nothing', () => {
      const accepted = reviewed(
        [DANGERS['column-dropped']],
        [
          { ...entryFor('column-dropped'), reason: 'Unused.' },
          entryFor('column-dropped', { keys: { column: 'nikname' } })
        ]
      );
      const nothing = reviewed([DANGERS['column-dropped']], [entryFor('table-dropped')]);

      expect(commentItems(accepted.record, accepted.accepting)[0]?.items[0]?.notes).toHaveLength(1);
      expect(commentItems(nothing.record, nothing.accepting)[0]?.items[0]?.notes).toEqual([]);
    });
  });

  test('takes the same words of a change however the record was made', () => {
    const [added] = commentItems(
      recordOf({ changes: [recordChangeFor(CHANGES['table-added'])] }),
      NO_ACCEPTING
    );

    expect(added?.items[0]?.text).toBe('Table **`users`** added.');
  });

  test('lists every group the comment names once, in the order of the table of groups', () => {
    expect(Object.keys(COMMENT_GROUPS).sort()).toEqual([...COMMENT_GROUP_ORDER].sort());
    expect(COMMENT_GROUP_ORDER.slice(0, 3)).toEqual(['danger', 'warning', 'note']);
  });
});
