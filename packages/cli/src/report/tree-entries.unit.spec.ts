// `findingEntries`, `changeEntries` and `driftEntries`: the rows of a report's tree, the findings
// grouped by table and ordered gravest first, the changes in the diff's order with their signs, and
// the drift with the mark of a failure

import { describe, expect, test } from 'bun:test';

import { asKey, asName, asPath } from '@bfloo/words';

import type { Finding } from '../findings/types.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { at, CHANGES, FINDINGS, found, foundEnum } from '../review/review.fixtures.ts';
import type { AcceptedFinding, RecordFinding } from '../review/types.ts';
import { changeEntries, driftEntries, findingEntries } from './tree-entries.ts';

// A finding as a record holds it: with the words a person reads and the link, which these rows
// do not use
function recordFinding(finding: Finding): RecordFinding {
  return { ...finding, sentence: '', docs: '' };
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
        finding: FINDINGS['column-dropped']
      },
      {
        group: { kind: 'table', name: 'users' },
        object: 'name',
        mark: 'warn',
        text: ['renamed from full_name: code that still uses the old name fails'],
        code: 'column-renamed',
        finding: FINDINGS['column-renamed']
      }
    ]);
  });

  test('gives each row the finding it is about, the same object, and a change’s row none', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];

    const entries = findingEntries(findings);

    expect(findings.every((finding) => entries.some((row) => row.finding === finding))).toBe(true);
    expect(changeEntries([CHANGES['table-added']])[0]?.finding).toBeUndefined();
  });

  test('ends the text of a finding the file accepted with where its entry is, and no other', () => {
    const [dropped, renamed] = [FINDINGS['column-dropped'], FINDINGS['column-renamed']];
    const accepted: AcceptedFinding[] = [
      {
        ...recordFinding(dropped),
        by: 'file',
        entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.' }
      }
    ];

    const entries = findingEntries([dropped, renamed], { accepted });

    expect(entries.map(({ text }) => text)).toEqual([
      ['dropped: its data is lost', ' (accepted, ', asPath('bfloo/accepted-dangers.yaml:5'), ')'],
      ['renamed from full_name: code that still uses the old name fails']
    ]);
  });

  test('names the file as a person is shown it, from where bfloo runs, when it is told to', () => {
    const dropped = FINDINGS['column-dropped'];
    const accepted: AcceptedFinding[] = [
      {
        ...recordFinding(dropped),
        by: 'file',
        entry: { path: 'apps/api/bfloo/accepted-dangers.yaml', line: 2, reason: 'Unused.' }
      }
    ];

    const [entry] = findingEntries([dropped], { accepted, file: 'bfloo/accepted-dangers.yaml' });

    expect(entry?.text).toEqual([
      'dropped: its data is lost',
      ' (accepted, ',
      asPath('bfloo/accepted-dangers.yaml:2'),
      ')'
    ]);
  });

  test('ends the text of a finding the flag accepted with the flag', () => {
    const dropped = FINDINGS['column-dropped'];

    const [entry] = findingEntries([dropped], {
      accepted: [{ ...recordFinding(dropped), by: 'flag' }]
    });

    expect(entry?.text).toEqual([
      'dropped: its data is lost',
      ' (accepted, ',
      asKey('--accept-danger'),
      ')'
    ]);
  });

  test('puts a note under the row of a danger an entry nearly names, and under no other', () => {
    const [dropped, other] = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
    const nearMisses = [
      { finding: dropped, entry, key: 'column', written: 'emial', found: 'email' }
    ];

    const entries = findingEntries([dropped, other], { nearMisses });

    expect(entries.map(({ after }) => after)).toEqual([
      [
        [
          asPath('bfloo/accepted-dangers.yaml:5'),
          ' names ',
          asName('emial'),
          ': did you mean ',
          asName('email'),
          '?'
        ]
      ],
      undefined
    ]);
  });

  test('puts no note under a row that was accepted, by whatever way', () => {
    const dropped = FINDINGS['column-dropped'];
    const entry = { code: 'column-dropped', keys: {}, reason: 'Unused.', line: 5 } as const;
    const nearMisses = [
      { finding: dropped, entry, key: 'column', written: 'emial', found: 'email' }
    ];

    const [row] = findingEntries([dropped], {
      accepted: [{ ...recordFinding(dropped), by: 'flag' }],
      nearMisses
    });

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
      ['index added: writes to `users` wait while it is built, unless it is built CONCURRENTLY']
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
