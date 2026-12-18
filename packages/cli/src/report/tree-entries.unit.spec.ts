// `findingEntries`, `changeEntries` and `driftEntries`: the rows of a report's tree, the findings
// grouped by table and ordered gravest first, the changes in the diff's order with their signs, and
// the drift with the mark of a failure

import { describe, expect, test } from 'bun:test';

import { asKey, asName, asPath } from '@bfloo/words';

import type { Finding } from '../findings/types.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import {
  at,
  CHANGES,
  FINDINGS,
  found,
  foundEnum,
  recordChangeFor
} from '../review/review.fixtures.ts';
import type { AcceptedEntry, AcceptedWay, RecordFinding } from '../review/types.ts';
import {
  changeEntries,
  driftEntries,
  type FindingRows,
  findingEntries as rowsOfRecord
} from './tree-entries.ts';

// A finding as a record holds it: with the words a person reads and the link, which these rows
// do not use, and how it was accepted (not, unless said)
function recordFinding(finding: Finding, accepted: AcceptedWay | null = null): RecordFinding {
  return {
    ...finding,
    changes: finding.changes.map(recordChangeFor),
    sentence: '',
    docs: '',
    accepted
  };
}

// The entry of the file that accepts a danger in these specs: new unless said
function entryOf(parts: Partial<AcceptedEntry> = {}): AcceptedEntry {
  return { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true, ...parts };
}

// The rows of findings, each made a record's finding first unless it already is one
function findingEntries(findings: readonly (Finding | RecordFinding)[], rows?: FindingRows) {
  return rowsOfRecord(
    findings.map((finding) => ('accepted' in finding ? finding : recordFinding(finding))),
    rows
  );
}

// What a row says of where it sits: its group's name, its object and its mark
function placeOf(entries: ReturnType<typeof findingEntries>): [string, string | null, string][] {
  return entries.map(({ group, object, mark }) => [group.name, object, mark ?? '']);
}

describe('findingEntries', () => {
  test('gives a finding’s mark by its severity, its predicate as text and its code', () => {
    expect(findingEntries([FINDINGS['column-dropped'], FINDINGS['column-renamed']])).toEqual([
      {
        group: { kind: 'table', name: 'users' },
        object: 'email',
        mark: 'fail',
        text: ['dropped: its data is lost'],
        code: 'column-dropped',
        finding: recordFinding(FINDINGS['column-dropped'])
      },
      {
        group: { kind: 'table', name: 'users' },
        object: 'name',
        mark: 'warn',
        text: ['renamed from full_name: code that still uses the old name fails'],
        code: 'column-renamed',
        finding: recordFinding(FINDINGS['column-renamed'])
      }
    ]);
  });

  test('gives each row the finding it is about, as the record holds it, and a change’s row none', () => {
    const findings = [
      recordFinding(FINDINGS['column-dropped']),
      recordFinding(FINDINGS['table-dropped'])
    ];

    const entries = findingEntries(findings);

    expect(findings.every((finding) => entries.some((row) => row.finding === finding))).toBe(true);
    expect(changeEntries([CHANGES['table-added']])[0]?.finding).toBeUndefined();
  });

  test('says nothing of acceptance when it is not told whose text the rows are for', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf()
    });

    const [entry] = findingEntries([dropped]);

    expect(entry?.text).toEqual(['dropped: its data is lost']);
    expect(entry?.after).toBeUndefined();
  });

  test('ends the text of a finding the file accepted with where its entry is, and no other', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf()
    });
    const renamed = recordFinding(FINDINGS['column-renamed']);

    const entries = findingEntries([dropped, renamed], { via: 'review' });

    expect(entries.map(({ text }) => text)).toEqual([
      ['dropped: its data is lost', ' (accepted, ', asPath('bfloo/accepted-dangers.yaml:5'), ')'],
      ['renamed from full_name: code that still uses the old name fails']
    ]);
    expect(entries.map(({ after }) => after)).toEqual([undefined, undefined]);
  });

  test('names the file as a person is shown it, from where bfloo runs, when it is told to', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf({ path: 'apps/api/bfloo/accepted-dangers.yaml', line: 2 })
    });

    const [entry] = findingEntries([dropped], {
      via: 'review',
      file: 'bfloo/accepted-dangers.yaml'
    });

    expect(entry?.text).toEqual([
      'dropped: its data is lost',
      ' (accepted, ',
      asPath('bfloo/accepted-dangers.yaml:2'),
      ')'
    ]);
  });

  test('ends the text of a finding accepted by an earlier entry with `accepted earlier`, and a note under it', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf({ new: false })
    });

    const [entry] = findingEntries([dropped], { via: 'review' });

    expect(entry?.text).toEqual([
      'dropped: its data is lost',
      ' (accepted earlier, ',
      asPath('bfloo/accepted-dangers.yaml:5'),
      ')'
    ]);
    expect(entry?.after).toEqual([
      ['the entry is older than this pull request: check that its reason still holds']
    ]);
  });

  test('words the note of an earlier entry for the gate as already deployed', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf({ new: false })
    });

    const [entry] = findingEntries([dropped], { via: 'gate' });

    expect(entry?.after).toEqual([
      ['the entry was already deployed: check that its reason still holds']
    ]);
  });

  test('puts no note under a row accepted by a new entry', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], {
      by: 'file',
      match: 'exact',
      entry: entryOf({ new: true })
    });

    expect(findingEntries([dropped], { via: 'gate' })[0]?.after).toBeUndefined();
  });

  test('ends the text of a finding the flag accepted with the flag', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], { by: 'flag' });

    const [entry] = findingEntries([dropped], { via: 'gate' });

    expect(entry?.text).toEqual([
      'dropped: its data is lost',
      ' (accepted, ',
      asKey('--accept-danger'),
      ')'
    ]);
    expect(entry?.after).toBeUndefined();
  });

  test('puts a note under the row of a danger an entry nearly names, and under no other', () => {
    const [dropped, other] = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
    const nearMisses = [
      { finding: dropped, at: 0, entry, key: 'column', written: 'emial', found: 'email' }
    ];

    const entries = findingEntries([dropped, other], { nearMisses });

    expect(entries.map(({ after }) => after)).toEqual([
      [
        [
          asPath('bfloo/accepted-dangers.yaml:5'),
          " names '",
          asName('emial'),
          "': did you mean ",
          asName('email'),
          '?'
        ]
      ],
      undefined
    ]);
  });

  describe('a finding that holds for partitions', () => {
    // `count` partitions of `events`
    const some = (count: number) =>
      Array.from({ length: count }, (_, index) => at(`events_${index + 1}`));

    test('puts the names alone under a table dropped, whose predicate counts them', () => {
      const dropped = {
        ...found('table-dropped', 'danger', null, {}, at('events')),
        partitions: some(6)
      };
      const [row] = findingEntries([dropped]);

      expect(row?.text).toEqual(['dropped with its 6 partitions: its data is lost']);
      expect(row?.after).toEqual([
        [asName('events_1'), ', ', asName('events_2'), ', ', asName('events_3'), ' and 3 more']
      ]);
    });

    test('puts `also in its` and the names under any other finding, its predicate unchanged', () => {
      const column = {
        ...found('column-dropped', 'danger', 'payload', {}, at('orders')),
        partitions: [at('orders_asia'), at('orders_eu'), at('orders_us')]
      };
      const [row] = findingEntries([column]);

      expect(row?.text).toEqual(['dropped: its data is lost']);
      expect(row?.after).toEqual([
        [
          'also in its 3 partitions: ',
          asName('orders_asia'),
          ', ',
          asName('orders_eu'),
          ' and ',
          asName('orders_us')
        ]
      ]);
    });

    test('puts the note before the earlier-entry and near-miss notes, and keeps a schema', () => {
      const column = {
        ...found('column-dropped', 'danger', 'payload', {}, at('orders')),
        partitions: [at('orders_old', 'archive')]
      };
      const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
      const nearMisses = [
        { finding: column, at: 0, entry, key: 'column', written: 'emial', found: 'email' }
      ];
      const accepted: AcceptedWay = { by: 'file', entry: entryOf({ new: false }), match: 'exact' };
      const [near] = findingEntries([column], { nearMisses });
      const [earlier] = findingEntries([{ ...recordFinding(column, accepted) }], { via: 'review' });

      expect(near?.after?.[0]).toEqual(['also in its 1 partition: ', asName('archive.orders_old')]);
      expect(near?.after).toHaveLength(2);
      expect(earlier?.after?.[0]).toEqual([
        'also in its 1 partition: ',
        asName('archive.orders_old')
      ]);
      expect(earlier?.after).toHaveLength(2);
    });

    test('leaves the note out when asked, for the comment to put first itself', () => {
      const column = {
        ...found('column-dropped', 'danger', 'payload', {}, at('orders')),
        partitions: some(2)
      };

      expect(findingEntries([column], { withoutPartitionNote: true })[0]?.after).toBeUndefined();
    });
  });

  test('finds a near miss’s row by its place among the findings, not by the finding', () => {
    const [first, second] = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
    const nearMisses = [
      { finding: second, at: 1, entry, key: 'column', written: 'emial', found: 'email' }
    ];

    const entries = findingEntries([first, second], { nearMisses });

    expect(entries.map(({ after }) => after !== undefined)).toEqual([false, true]);
  });

  test('ends the text of a type change accepted by its final type with the entry’s own from', () => {
    const changed = recordFinding(FINDINGS['type-changed'], {
      by: 'file',
      match: 'final_type',
      entry: entryOf({ line: 2, from: 'bigint' })
    });

    const [entry] = findingEntries([changed], { via: 'gate' });

    expect(entry?.text.slice(1)).toEqual([
      ' (accepted by its final type, ',
      asPath('bfloo/accepted-dangers.yaml:2'),
      '; the entry says ',
      asKey('from'),
      ' ',
      asName('bigint'),
      ')'
    ]);
    expect(entry?.after).toBeUndefined();
  });

  test('says accepted earlier by its final type for an earlier entry, with the earlier note under it', () => {
    const changed = recordFinding(FINDINGS['type-changed'], {
      by: 'file',
      match: 'final_type',
      entry: entryOf({ line: 2, new: false, from: 'bigint' })
    });

    const [entry] = findingEntries([changed], {
      via: 'gate',
      file: '../bfloo/accepted-dangers.yaml'
    });

    expect(entry?.text.slice(1)).toEqual([
      ' (accepted earlier by its final type, ',
      asPath('../bfloo/accepted-dangers.yaml:2'),
      '; the entry says ',
      asKey('from'),
      ' ',
      asName('bigint'),
      ')'
    ]);
    expect(entry?.after).toEqual([
      ['the entry was already deployed: check that its reason still holds']
    ]);
  });

  test('reads a type change whose from matched too as an exact match does', () => {
    const changed = recordFinding(FINDINGS['type-changed'], {
      by: 'file',
      match: 'exact',
      entry: entryOf({ line: 2 })
    });

    const [entry] = findingEntries([changed], { via: 'gate' });

    expect(entry?.text.slice(1)).toEqual([
      ' (accepted, ',
      asPath('bfloo/accepted-dangers.yaml:2'),
      ')'
    ]);
  });

  describe('the note under a near miss at the gate', () => {
    // A near miss of the dropped column's finding on a key, written as the entry has it. The keys
    // `enum` and `label` on a `column-dropped` are synthetic: they cover the words, not a state a
    // run can reach
    function missOn(key: string, written: string, found: string) {
      const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 2 } as const;
      return [{ finding: FINDINGS['column-dropped'], at: 0, entry, key, written, found }];
    }

    test.each(['schema', 'table', 'column', 'enum', 'label'])(
      'says the entry’s name and the deployed commit’s for a near miss on %s, as a name',
      (key) => {
        const [row] = findingEntries([FINDINGS['column-dropped']], {
          via: 'gate',
          deployed: 'main 35e3b30',
          nearMisses: missOn(key, 'nickname', 'nick')
        });

        expect(row?.after).toEqual([
          [
            asPath('bfloo/accepted-dangers.yaml:2'),
            ' accepts it as ',
            asName('nickname'),
            '; the commit deployed, main 35e3b30, has it as ',
            asName('nick'),
            ': accept it under that name for this deploy'
          ]
        ]);
      }
    );

    test('keeps today’s words for a near miss on to', () => {
      const [row] = findingEntries([FINDINGS['column-dropped']], {
        via: 'gate',
        deployed: 'main 35e3b30',
        nearMisses: missOn('to', 'numeric(10,2)', 'numeric(12,2)')
      });

      expect(row?.after).toEqual([
        [
          asPath('bfloo/accepted-dangers.yaml:2'),
          " names '",
          asName('numeric(10,2)'),
          "': did you mean ",
          asName('numeric(12,2)'),
          '?'
        ]
      ]);
    });

    test('keeps a review’s words for a name, though a deployed commit is given', () => {
      const [row] = findingEntries([FINDINGS['column-dropped']], {
        via: 'review',
        deployed: 'main 35e3b30',
        nearMisses: missOn('column', 'nikname', 'nickname')
      });
      const [plain] = findingEntries([FINDINGS['column-dropped']], {
        nearMisses: missOn('column', 'nikname', 'nickname')
      });

      expect(row?.after).toEqual(plain?.after);
      expect(row?.after).toEqual([
        [
          asPath('bfloo/accepted-dangers.yaml:2'),
          " names '",
          asName('nikname'),
          "': did you mean ",
          asName('nickname'),
          '?'
        ]
      ]);
    });

    test('names the file as it is shown', () => {
      const [row] = findingEntries([FINDINGS['column-dropped']], {
        via: 'gate',
        deployed: '35e3b30',
        file: '../bfloo/accepted-dangers.yaml',
        nearMisses: missOn('table', 'users', 'people')
      });

      expect(row?.after?.[0]?.[0]).toEqual(asPath('../bfloo/accepted-dangers.yaml:2'));
      expect(row?.after?.[0]).toContain('; the commit deployed, 35e3b30, has it as ');
    });
  });

  test('puts a note under the row of a danger an entry for another database names, and under no other', () => {
    const [dropped, other] = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const entry = {
      code: 'column-dropped',
      database: 'analytics',
      keys: {},
      reason: 'Unused.',
      line: 7
    } as const;
    const skipped = [
      { finding: dropped, at: 0, entry, entryDatabase: 'analytics', runDatabase: undefined }
    ];

    const entries = findingEntries([dropped, other], { skipped });

    expect(entries.map(({ after }) => after)).toEqual([
      [
        [
          asPath('bfloo/accepted-dangers.yaml:7'),
          ' accepts this for the database ',
          asName('analytics'),
          '; this run named no database (',
          asKey('--db'),
          ')'
        ]
      ],
      undefined
    ]);
  });

  test('says in the note which database the run checks, and names the file as it is shown', () => {
    const dropped = FINDINGS['column-dropped'];
    const entry = {
      code: 'column-dropped',
      database: 'analytics',
      keys: {},
      reason: 'Unused.',
      line: 7
    } as const;
    const skipped = [
      { finding: dropped, at: 0, entry, entryDatabase: 'analytics', runDatabase: 'main' }
    ];

    const [row] = findingEntries([dropped], { skipped, file: '../bfloo/accepted-dangers.yaml' });

    expect(row?.after).toEqual([
      [
        asPath('../bfloo/accepted-dangers.yaml:7'),
        ' accepts this for the database ',
        asName('analytics'),
        '; this run checks ',
        asName('main')
      ]
    ]);
  });

  test('puts no skipped note under a row that was accepted', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], { by: 'flag' });
    const entry = {
      code: 'column-dropped',
      database: 'analytics',
      keys: {},
      reason: 'Unused.',
      line: 7
    } as const;
    const skipped = [
      { finding: dropped, at: 0, entry, entryDatabase: 'analytics', runDatabase: undefined }
    ];

    const [row] = findingEntries([dropped], { via: 'gate', skipped });

    expect(row?.after).toBeUndefined();
  });

  test('puts no near-miss note under a row that was accepted, by whatever way', () => {
    const dropped = recordFinding(FINDINGS['column-dropped'], { by: 'flag' });
    const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
    const nearMisses = [
      { finding: dropped, at: 0, entry, key: 'column', written: 'emial', found: 'email' }
    ];

    const [row] = findingEntries([dropped], { via: 'gate', nearMisses });

    expect(row?.after).toBeUndefined();
  });

  test('orders the tables holding a danger, then a warning, then only notes, the diff’s order between equals', () => {
    const entries = findingEntries([
      found('default-removed', 'note', 'a', { before: '1' }, at('n1')),
      found('column-renamed', 'warning', 'b', { before: 'x' }, at('w1')),
      found('column-dropped', 'danger', 'c', {}, at('d1')),
      found('default-removed', 'note', 'd', { before: '1' }, at('d1')),
      found('column-dropped', 'danger', 'e', {}, at('d2')),
      found('default-removed', 'note', 'f', { before: '1' }, at('n2')),
      found('column-renamed', 'warning', 'g', { before: 'x' }, at('w2'))
    ]);

    expect(placeOf(entries).map(([table]) => table)).toEqual([
      'd1',
      'd1',
      'd2',
      'w1',
      'w2',
      'n1',
      'n2'
    ]);
  });

  test('orders the findings of a table gravest first, the diff’s order between equals', () => {
    const entries = findingEntries([
      found('default-removed', 'note', 'n1', { before: '1' }),
      found('column-dropped', 'danger', 'd1'),
      found('column-renamed', 'warning', 'w1', { before: 'x' }),
      found('default-removed', 'note', 'n2', { before: '1' }),
      found('column-dropped', 'danger', 'd2')
    ]);

    expect(placeOf(entries).map(([, object]) => object)).toEqual(['d1', 'd2', 'w1', 'n1', 'n2']);
  });

  test('gathers a table’s findings together even when the diff has them apart', () => {
    const entries = findingEntries([
      found('column-dropped', 'danger', 'a', {}, at('first')),
      found('column-dropped', 'danger', 'b', {}, at('second')),
      found('column-dropped', 'danger', 'c', {}, at('first'))
    ]);

    expect(placeOf(entries).map(([table, object]) => `${table}.${object}`)).toEqual([
      'first.a',
      'first.c',
      'second.b'
    ]);
  });

  test('puts an enum type’s findings in a group of their own, ranked as a table’s are', () => {
    const entries = findingEntries([
      found('default-removed', 'note', 'a', { before: '1' }),
      foundEnum('enum-label-removed', 'danger', { label: 'X' })
    ]);

    expect(entries.map(({ group }) => group)).toEqual([
      { kind: 'type', name: 'status' },
      { kind: 'table', name: 'users' }
    ]);
  });

  test('gives none for no findings', () => {
    expect(findingEntries([])).toEqual([]);
  });
});

describe('findingEntries with the comment’s marks', () => {
  test('tells each predicate with its names in code spans, the place and the order unchanged', () => {
    const findings = [FINDINGS['index-added'], FINDINGS['table-renamed']];
    const plain = findingEntries(findings);
    const coded = findingEntries(findings, { marks: CODE_MARKS });

    expect(coded.map(({ group, object, mark, code }) => [group, object, mark, code])).toEqual(
      plain.map(({ group, object, mark, code }) => [group, object, mark, code])
    );
    expect(coded.map(({ text }) => text)).toEqual([
      ['renamed from `users`: code that still uses the old name fails'],
      ['index added: if it is not built CONCURRENTLY, writes to `users` wait until it is done']
    ]);
  });
});

describe('changeEntries with the comment’s marks', () => {
  test('tells each change’s words with its names in code spans', () => {
    expect(changeEntries([CHANGES['table-renamed']], CODE_MARKS)).toEqual([
      {
        group: { kind: 'table', name: 'people' },
        object: null,
        sign: '~',
        text: ['renamed from `users`']
      }
    ]);
  });
});

describe('changeEntries', () => {
  test('gives each change with its sign and its words, in the diff’s order', () => {
    expect(changeEntries([CHANGES['table-added'], CHANGES['column-removed']])).toEqual([
      {
        group: { kind: 'table', name: 'users' },
        object: null,
        sign: '+',
        text: ['table added']
      },
      {
        group: { kind: 'table', name: 'users' },
        object: 'email',
        sign: '-',
        text: ['column removed']
      }
    ]);
  });
});

describe('driftEntries', () => {
  test('gives each difference the mark of a failure and words naming the target, in the diff’s order', () => {
    expect(driftEntries([CHANGES['table-added'], CHANGES['column-removed']], 'production')).toEqual(
      [
        {
          group: { kind: 'table', name: 'users' },
          object: null,
          mark: 'fail',
          text: ['table only on production']
        },
        {
          group: { kind: 'table', name: 'users' },
          object: 'email',
          mark: 'fail',
          text: ['column missing on production']
        }
      ]
    );
  });

  test('gives none for no drift', () => {
    expect(driftEntries([], 'production')).toEqual([]);
  });
});
