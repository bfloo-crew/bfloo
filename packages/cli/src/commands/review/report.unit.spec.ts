// `renderReview`'s text, read whole as a person sees it, and `exitCodeOf`: the verdict for each
// outcome, the direction, the counts, the findings grouped by table and ordered, the changes when
// there is no finding, the cuts, the next step, the footer and the files written, in a pipe, on a
// terminal 80 columns wide and in 16 colours

import { describe, expect, test } from 'bun:test';

import type { Change } from '../../diff/types.ts';
import { FINDING_CODES } from '../../findings/codes.fixtures.ts';
import { render } from '../../output/terminal.ts';
import { SHOWN_FINDINGS } from '../../report/constants.ts';
import { FINDINGS_DOCS, SHOWN_LEFT_OUT } from '../../review/constants.ts';
import {
  at,
  CHANGES,
  FINDINGS,
  found,
  foundEnum,
  foundIndex,
  recordOf,
  revision
} from '../../review/review.fixtures.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// The direction lines every review of the fixtures' record shows
const DIRECTION = ['  main aaaaaaa ──▶ feat/x bbbbbbb', '  from where feat/x branched off main'];

// The line after the findings, which says where each is told
const DOCS_LINE = `  What each finding means: ${FINDINGS_DOCS}`;

// The text of a review as a pipe gets it
function shown(
  record: ReturnType<typeof recordOf>,
  written: WrittenFiles = {},
  headName?: string
): string {
  return render(renderReview(record, written, headName), 0);
}

// The lines of a review as a pipe gets them, the final line break dropped
function linesOf(record: ReturnType<typeof recordOf>, written: WrittenFiles = {}): string[] {
  return shown(record, written).split('\n').slice(0, -1);
}

// The lines of the tree (or of the list of changes): those after the counts line and the blank
// line under it, found by the counts line's content, not by a fixed index
function treeOf(record: ReturnType<typeof recordOf>): string[] {
  const lines = linesOf(record);
  const counts = lines.findIndex((line) => / changes?\s+✗ \d+ dangers?/.test(line));
  return lines.slice(counts + 2);
}

describe('renderReview: the verdict', () => {
  test('says a review with no changes found no schema changes', () => {
    expect(shown(recordOf())).toBe(
      [
        'bfloo review · passed · no schema changes',
        '',
        ...DIRECTION,
        '',
        '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        ''
      ].join('\n')
    );
  });

  test('says a review with changes and no findings found no destructive or risky steps', () => {
    const record = recordOf({ changes: [CHANGES['table-added']] });

    expect(linesOf(record)[0]).toBe('bfloo review · passed · no destructive or risky steps');
    expect(exitCodeOf(record)).toBe(0);
  });

  test.each([
    { dangers: 1, sentence: '1 danger blocks this pull request' },
    { dangers: 2, sentence: '2 dangers block this pull request' }
  ])('says $dangers danger(s) of a failed review', ({ dangers, sentence }) => {
    const record = recordOf({
      findings: Array.from({ length: dangers }, () => FINDINGS['column-dropped'])
    });

    expect(linesOf(record)[0]).toBe(`bfloo review · failed · ${sentence}`);
    expect(exitCodeOf(record)).toBe(1);
  });

  test.each([
    {
      findings: [FINDINGS['column-renamed'], FINDINGS['default-removed']],
      sentence: 'no dangers; 1 warning and 1 note to read'
    },
    {
      findings: [FINDINGS['column-renamed'], FINDINGS['table-renamed']],
      sentence: 'no dangers; 2 warnings to read'
    },
    {
      findings: [
        FINDINGS['default-removed'],
        FINDINGS['identity-added'],
        FINDINGS['default-removed']
      ],
      sentence: 'no dangers; 3 notes to read'
    }
  ])('says a pass with findings only the kinds there are: $sentence', ({ findings, sentence }) => {
    const record = recordOf({ findings: [...findings] });

    expect(linesOf(record)[0]).toBe(`bfloo review · passed · ${sentence}`);
    expect(exitCodeOf(record)).toBe(0);
  });

  test('shows the verdict as a red badge when failed, a green one when passed, in colour', () => {
    const failed = render(
      renderReview(recordOf({ findings: [FINDINGS['column-dropped']] }), {}),
      16
    );
    const passed = render(renderReview(recordOf(), {}), 16);

    expect(failed).toContain('\x1b[41m failed \x1b[49m');
    expect(passed).toContain('\x1b[42m passed \x1b[49m');
  });
});

describe('renderReview: the direction and the counts', () => {
  test('draws the merge base and the head with their short commits, and where the head branched off', () => {
    const record = recordOf({
      base: revision('origin/main', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c'),
      head: revision('drop-nickname', '751f3091a2b3c4d5e6f708192a3b4c5d6e7f8091')
    });

    expect(linesOf(record).slice(2, 4)).toEqual([
      '  origin/main 6d062a8 ──▶ drop-nickname 751f309',
      '  from where drop-nickname branched off origin/main'
    ]);
  });

  test('shows the name it is given for the head, not the ref as typed, and leaves the record alone', () => {
    const record = recordOf({ head: revision('HEAD', 'b'.repeat(40)) });

    expect(shown(record, {}, 'drop-nickname')).toContain(
      '  main aaaaaaa ──▶ drop-nickname bbbbbbb\n  from where drop-nickname branched off main\n'
    );
    expect(shown(record)).toContain('  main aaaaaaa ──▶ HEAD bbbbbbb\n');
    expect(record.head.ref).toBe('HEAD');
  });

  test('counts the changes and each severity, in the singular for one', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(linesOf(record)[5]).toBe('  1 change   ✗ 1 danger   ⚠ 0 warnings   • 1 note');
  });
});

describe('renderReview: the findings', () => {
  test('tells each finding as a tree under its table, with its mark, its name, its words and its code', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(shown(record)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        ...DIRECTION,
        '',
        '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ email    dropped: its data is lost  column-dropped',
        "  └─ • status   loses its default 'new'::text: an insert that leaves it out no longer gets that value  default-removed",
        '',
        '  Next: fix the danger, or have a person accept it at deploy (bfloo gate --accept-danger).',
        DOCS_LINE,
        ''
      ].join('\n')
    );
  });

  test('says the dangers in the plural in the next step', () => {
    const record = recordOf({
      findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']]
    });

    expect(shown(record)).toContain(
      '  Next: fix the dangers, or have a person accept them at deploy (bfloo gate --accept-danger).\n'
    );
  });

  test('says nothing to do next when it passed, and still says where each finding is told', () => {
    const text = shown(recordOf({ findings: [FINDINGS['column-renamed']] }));

    expect(text).not.toContain('Next:');
    expect(text.split('\n').filter((line) => line === DOCS_LINE)).toHaveLength(1);
  });

  test('says no finding page when there is no finding', () => {
    expect(shown(recordOf())).not.toContain('What each finding means');
    expect(shown(recordOf({ changes: [CHANGES['table-added']] }))).not.toContain(
      'What each finding means'
    );
  });

  test('shows a finding about a table as the table’s own row, with its mark', () => {
    const record = recordOf({ findings: [FINDINGS['table-dropped']] });

    expect(treeOf(record).slice(0, 1)).toEqual([
      '  ✗ users   dropped: its data is lost  table-dropped'
    ]);
  });

  test('shows a table in another schema with its schema, and `public` never', () => {
    const record = recordOf({
      findings: [
        found('column-dropped', 'danger', 'id', {}, at('events', 'audit')),
        FINDINGS['column-dropped']
      ]
    });
    const text = shown(record);

    expect(text).toContain('\n  audit.events\n');
    expect(text).toContain('\n  users\n');
    expect(text).not.toContain('public.');
  });

  test('shows an enum type’s findings under `type <name>`, a label as the item', () => {
    const record = recordOf({
      findings: [FINDINGS['enum-label-removed'], FINDINGS['enum-label-renamed']]
    });

    expect(treeOf(record).slice(0, 3)).toEqual([
      '  type status',
      '  ├─ ✗ ARCHIVED     label removed: the migration fails if any row still holds it  enum-label-removed',
      '  └─ ⚠ Flea bites   label renamed from Flea bite: code that still writes the old label fails  enum-label-renamed'
    ]);
  });

  test('shows a finding about the enum type itself as the type’s own row, its labels under it', () => {
    const record = recordOf({
      findings: [FINDINGS['enum-label-removed'], FINDINGS['enum-labels-reordered']]
    });

    expect(treeOf(record).slice(0, 2)).toEqual([
      '  • type status   labels change order: comparisons and ORDER BY on it follow the new order  enum-labels-reordered',
      '  └─ ✗ ARCHIVED   label removed: the migration fails if any row still holds it  enum-label-removed'
    ]);
  });

  test('groups by table, the table holding a danger first, then a warning, then only notes', () => {
    const record = recordOf({
      findings: [
        found('default-removed', 'note', 'a', { before: '1' }, at('notes_only')),
        found('column-renamed', 'warning', 'b', { before: 'x' }, at('warns')),
        found('column-dropped', 'danger', 'c', {}, at('dangers')),
        found('default-removed', 'note', 'd', { before: '1' }, at('dangers'))
      ]
    });
    const tables = linesOf(record).filter((line) => /^ {2}\w+$/.test(line));

    expect(tables).toEqual(['  dangers', '  warns', '  notes_only']);
  });

  test('keeps the diff’s order between tables and between findings that are equally grave', () => {
    const record = recordOf({
      findings: [
        found('column-dropped', 'danger', 'second', {}, at('b')),
        found('column-dropped', 'danger', 'first', {}, at('a')),
        found('column-dropped', 'danger', 'third', {}, at('a'))
      ]
    });
    const lines = treeOf(record).slice(0, 5);

    expect(lines.map((line) => line.split('  ').filter(Boolean)[0])).toEqual([
      'b',
      '└─ ✗ second',
      'a',
      '├─ ✗ first',
      '└─ ✗ third'
    ]);
  });

  test('puts the gravest finding of a table first, whatever the diff’s order', () => {
    const record = recordOf({
      findings: [
        found('default-removed', 'note', 'n', { before: '1' }),
        found('column-renamed', 'warning', 'w', { before: 'x' }),
        found('column-dropped', 'danger', 'd')
      ]
    });

    expect(
      treeOf(record)
        .slice(1, 4)
        .map((line) => line.slice(0, 8))
    ).toEqual(['  ├─ ✗ d', '  ├─ ⚠ w', '  └─ • n']);
  });

  test('shows an index finding under its table by the index’s name', () => {
    const record = recordOf({
      findings: [
        foundIndex('index-added', 'note', { unique: false }, 'users_email_idx'),
        FINDINGS['column-dropped']
      ]
    });

    expect(treeOf(record)[2]).toBe(
      '  └─ • users_email_idx   index added: writes to users wait while it is built, unless it is built CONCURRENTLY  index-added'
    );
  });

  test('lists the first findings and counts the rest', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const lines = linesOf(record);

    expect(lines.filter((line) => line.includes('default-removed'))).toHaveLength(SHOWN_FINDINGS);
    expect(lines).toContain('  and 2 more findings in the record');
  });

  test('says one finding more than it lists in the singular', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 1 }, () => FINDINGS['default-removed'])
    });

    expect(linesOf(record)).toContain('  and 1 more finding in the record');
  });

  test('lists exactly the findings it shows, with no count line', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS }, () => FINDINGS['default-removed'])
    });
    const lines = linesOf(record);

    expect(lines.filter((line) => line.includes('default-removed'))).toHaveLength(SHOWN_FINDINGS);
    expect(lines.some((line) => line.includes('more finding'))).toBe(false);
  });

  test('cuts in the order shown: the dangers are kept, the notes of other tables go', () => {
    const notes = Array.from({ length: SHOWN_FINDINGS }, (_, at_) =>
      found('default-removed', 'note', 'n', { before: '1' }, at(`t${String(at_).padStart(2, '0')}`))
    );
    const record = recordOf({ findings: [...notes, FINDINGS['column-dropped']] });
    const text = shown(record);

    expect(text).toContain('column-dropped');
    expect(text).not.toContain('t19');
    expect(text).toContain('and 1 more finding in the record');
  });

  test.each(FINDING_CODES)('shows no Markdown backtick for a finding of code %s', (code) => {
    const record = recordOf({ findings: [FINDINGS[code]] });

    expect(shown(record)).not.toContain('`');
  });

  test('paints the mark and the name, the code dim, in colour', () => {
    const text = render(renderReview(recordOf({ findings: [FINDINGS['column-dropped']] }), {}), 16);

    expect(text).toContain(
      '\x1b[2m└─ \x1b[22m\x1b[31m✗\x1b[39m \x1b[1memail\x1b[22m   dropped: its data is lost'
    );
    expect(text).toContain('\x1b[2mcolumn-dropped\x1b[22m');
  });

  test('wraps a long sentence under itself on a terminal 80 columns wide, the code at the edge', () => {
    const record = recordOf({
      findings: [foundIndex('index-added', 'note', {}, 'users_email_idx')]
    });
    const lines = render(renderReview(record, {}), 0, 80).split('\n');

    expect(lines).toContain('  users');
    expect(lines).toContain(
      '  └─ • users_email_idx   index added: writes to users wait while it is built,'
    );
    expect(lines).toContain(
      '                         unless it is built CONCURRENTLY             index-added'
    );
  });
});

describe('renderReview: the changes, when there is no finding', () => {
  test('tells the changes as a tree by table, each with its sign', () => {
    const record = recordOf({
      changes: [
        CHANGES['table-added'],
        CHANGES['column-added'],
        CHANGES['column-removed'],
        CHANGES['column-changed']
      ]
    });

    expect(shown(record)).toBe(
      [
        'bfloo review · passed · no destructive or risky steps',
        '',
        ...DIRECTION,
        '',
        '  4 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        '',
        '  + users   table added',
        '  ├─ + age     column added (integer, NOT NULL, default 0)',
        '  ├─ - email   column removed',
        '  └─ ~ id      type changed: integer to bigint; NOT NULL added; default added: 0',
        ''
      ].join('\n')
    );
  });

  test('tells a changed column under a table that is not itself changed', () => {
    const record = recordOf({
      changes: [
        {
          type: 'column-changed',
          table: at('users'),
          column: 'email',
          fields: { type: { before: 'text', after: 'varchar(255)' } }
        }
      ]
    });

    expect(treeOf(record)).toEqual([
      '  users',
      '  └─ ~ email   type changed: text to varchar(255)'
    ]);
  });

  test('lists the first changes and counts the rest, in the singular for one', () => {
    const tables = (count: number): Change[] =>
      Array.from({ length: count }, (_, index) => ({
        type: 'table-added',
        table: at(`t${String(index).padStart(2, '0')}`),
        tableKind: 'table'
      }));
    const lines = linesOf(recordOf({ changes: tables(SHOWN_FINDINGS + 2) }));

    expect(lines.filter((line) => line.includes('table added'))).toHaveLength(SHOWN_FINDINGS);
    expect(lines).toContain('  and 2 more changes in the record');
    expect(linesOf(recordOf({ changes: tables(SHOWN_FINDINGS + 1) }))).toContain(
      '  and 1 more change in the record'
    );
    expect(linesOf(recordOf({ changes: tables(SHOWN_FINDINGS) })).join('\n')).not.toContain(
      'more change'
    );
  });

  test('shows the findings, not the changes, when there is a finding', () => {
    const record = recordOf({
      changes: [CHANGES['table-added']],
      findings: [FINDINGS['column-renamed']]
    });

    expect(shown(record)).not.toContain('table added');
    expect(shown(record)).toContain('column-renamed');
  });
});

describe('renderReview: the footer', () => {
  test('lists the tables left out in short words, after the findings', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']],
      baseLeftOut: [
        { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
        { namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' },
        { namespace: 'drizzle', name: '__drizzle_migrations', why: 'bookkeeping', tool: 'Drizzle' }
      ]
    });

    expect(shown(record).split('\n').slice(-6)).toEqual([
      DOCS_LINE,
      '',
      "  Not compared: bfloo.runs (the Bfloo CLI's own table)",
      "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
      '  Not compared: geo (created by the extension postgis)',
      ''
    ]);
  });

  test('lists the first left-out tables and counts the rest', () => {
    const baseLeftOut = Array.from({ length: SHOWN_LEFT_OUT + 2 }, (_, index) => ({
      namespace: 'bfloo',
      name: `t${String(index).padStart(2, '0')}`,
      why: 'bfloo' as const
    }));

    const lines = linesOf(recordOf({ baseLeftOut }));

    // The record lists them by name, so the zero-padded names are in the order they were made
    expect(lines).toContain(
      `  Not compared: bfloo.t${SHOWN_LEFT_OUT - 1} (the Bfloo CLI's own table)`
    );
    expect(lines.join('\n')).not.toContain(`bfloo.t${SHOWN_LEFT_OUT} `);
    expect(lines.at(-1)).toBe('  and 2 more');
  });

  test('says nothing of left-out tables when there are none', () => {
    expect(shown(recordOf())).not.toContain('Not compared');
  });

  test('says where the files were written, after the tables left out', () => {
    const record = recordOf({
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });

    expect(
      shown(record, { comment: 'out/comment.md', record: 'record.json' }).split('\n').slice(-5)
    ).toEqual([
      '',
      "  Not compared: bfloo.runs (the Bfloo CLI's own table)",
      '  Wrote the comment to out/comment.md.',
      '  Wrote the record to record.json.',
      ''
    ]);
  });

  test('says only the file that was written', () => {
    expect(shown(recordOf(), { comment: 'out/comment.md' })).toEndWith(
      ['', '  Wrote the comment to out/comment.md.', ''].join('\n')
    );
    expect(shown(recordOf(), { record: 'record.json' })).toEndWith(
      ['', '  Wrote the record to record.json.', ''].join('\n')
    );
  });

  test('shows the footer dim and a table’s name in the look of a path, in colour', () => {
    const record = recordOf({
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });

    expect(render(renderReview(record, {}), 16)).toContain(
      "  \x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});

describe('exitCodeOf', () => {
  test('is 1 for a failed review and 0 for one that passed', () => {
    expect(exitCodeOf(recordOf({ findings: [FINDINGS['column-dropped']] }))).toBe(1);
    expect(exitCodeOf(recordOf({ findings: [FINDINGS['column-renamed']] }))).toBe(0);
    expect(exitCodeOf(recordOf())).toBe(0);
  });

  test('is unmoved by a finding the tree shows under an enum type', () => {
    expect(exitCodeOf(recordOf({ findings: [foundEnum('enum-label-removed', 'danger')] }))).toBe(1);
  });
});
