// `renderReview`'s text, read whole as a person sees it, and `exitCodeOf`: the verdict for each
// outcome, the direction, the counts, the findings grouped by table and ordered, the changes when
// there is no finding, the cuts, the next step, the footer and the files written, in a pipe, on a
// terminal 80 columns wide and in 16 colours

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, asVariable, say } from '@bfloo/words';

import { type Accepting, acceptingOf, NO_ACCEPTING } from '../../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../../acceptance/constants.ts';
import { DANGERS, entryFor } from '../../acceptance/match.fixtures.ts';
import { matchDangers } from '../../acceptance/match.ts';
import { readAcceptances } from '../../acceptance/read.ts';
import { dangerSignature } from '../../acceptance/rules.ts';
import type { AcceptedDanger } from '../../acceptance/types.ts';
import { CONFIG_DOCS } from '../../config/constants.ts';
import type { Change } from '../../diff/types.ts';
import { FINDING_CODES } from '../../findings/codes.fixtures.ts';
import type { Finding } from '../../findings/types.ts';
import { render } from '../../output/terminal.ts';
import { SHOWN_FINDINGS, SHOWN_LEFT_OUT } from '../../report/constants.ts';
import {
  at,
  CHANGES,
  FINDINGS,
  found,
  foundEnum,
  foundIndex,
  PUBLIC_ONLY,
  recordOf,
  revision,
  STARTED_RUN
} from '../../review/review.fixtures.ts';
import type { RecordReference } from '../../review/types.ts';
import { FINDINGS_DOCS, NOT_CHECKED_LINE } from '../../test/manual.fixtures.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// The direction lines every review of the fixtures' record shows, and under them, after a blank
// line, its Schemas block: the fixtures' record compared `public` and saw no other schema (as of
// 2026-11-28)
const DIRECTION = [
  '  main aaaaaaa ──▶ feat/x bbbbbbb',
  '  from where feat/x branched off main',
  '',
  '  Schemas',
  '    ✓ compared (1)   public   (bfloo/config.yaml)'
];

// The lines that end every review, after a blank line (as of 2026-11-23): which PostgreSQL it ran
// on (the fixtures' `16.11`), a blank line, then what was checked and what was not (the footer's
// groups are a blank line apart, as of 2026-11-28)
const SCOPE = [
  '  Replayed on PostgreSQL 16.11.',
  '',
  '  Checked: tables, columns, constraints, indexes and enum types.',
  `  ${NOT_CHECKED_LINE}`
];

// The line after the findings, which says where each is told
const DOCS_LINE = `  What each finding means: ${FINDINGS_DOCS}`;

// The line that says where accepting a danger is told, above the line of the findings' page
const ACCEPT_LINE = `  How to accept a danger: ${ACCEPTED_DANGERS_DOCS}`;

// A reference of `public.profiles.id` onto `auth.users.id`, which the change adds or does not
function referenceOf(added: boolean): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
    kind: 'foreign_key',
    added
  };
}

// A rule above and below the entries, as a pipe shows it: 30 columns at the narrowest, two in
const RULE = `  ${'─'.repeat(30)}`;

// The text of a review as a pipe gets it
function shown(
  record: ReturnType<typeof recordOf>,
  written: WrittenFiles = {},
  headName?: string,
  accepting?: Accepting
): string {
  return render(renderReview(record, written, headName, accepting), 0);
}

// What a run tells of the accepted dangers, made as the command makes it: the findings of a
// record against the entries of a file at `bfloo/accepted-dangers.yaml`
function acceptingFor(
  findings: Finding[],
  entries: AcceptedDanger[] = [],
  database?: string,
  earlier: number[] = []
): ReturnType<typeof acceptingOf> {
  return acceptingOf({
    file: {
      entries,
      earlier: entries.filter(({ line }) => earlier.includes(line)).map(dangerSignature),
      path: 'bfloo/accepted-dangers.yaml',
      shown: 'bfloo/accepted-dangers.yaml'
    },
    findings,
    ...(database === undefined ? {} : { database, entryDatabase: database })
  });
}

// The lines of a review as a pipe gets them, the final line break dropped
function linesOf(record: ReturnType<typeof recordOf>, written: WrittenFiles = {}): string[] {
  return shown(record, written).split('\n').slice(0, -1);
}

// The lines of the tree (or of the list of changes): those after the counts line and the blank
// line under it, up to the blank line above the footer's first line, found by their content, not
// by a fixed index
function treeOf(record: ReturnType<typeof recordOf>): string[] {
  const lines = linesOf(record);
  const counts = lines.findIndex((line) => / changes?\s+✗ \d+ dangers?/.test(line));
  const footer = lines.findIndex((line) => line.startsWith('  Replayed on'));
  return lines.slice(counts + 2, footer - 1);
}

describe('renderReview: the verdict', () => {
  test('says a review with no changes found no changes in what was checked', () => {
    expect(shown(recordOf())).toBe(
      [
        'bfloo review · passed · no changes found in what was checked',
        '',
        ...DIRECTION,
        '',
        '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('says a review with changes and no findings found no risky steps in what was checked', () => {
    const record = recordOf({ changes: [CHANGES['table-added']] });

    expect(linesOf(record)[0]).toBe(
      'bfloo review · passed · no destructive or risky steps found in what was checked'
    );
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

describe('renderReview: the merged migrations removed or edited (as of 2026-12-23)', () => {
  // The run of a pull request that removes one migration of its base
  const REMOVING = { ...STARTED_RUN, migrationsRemoved: ['db/migrations/002_drop_phone.sql'] };

  test('passes, says how many in the verdict, and warns above the counts with the file and what to do', () => {
    const record = recordOf({ run: REMOVING });

    expect(linesOf(record).slice(0, 13)).toEqual([
      'bfloo review · passed · no changes found in what was checked; 1 merged migration removed',
      '',
      ...DIRECTION,
      '',
      '  ⚠ 1 migration that main has is removed here',
      '      db/migrations/002_drop_phone.sql',
      '    A database that ran it keeps what it did. To undo it, add a new migration.',
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
    expect(exitCodeOf(record)).toBe(0);
  });

  test('ends the sentence of a pass that accepted dangers with it too', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted } = acceptingFor(findings, [entryFor('column-dropped')]);

    expect(linesOf(recordOf({ findings, accepted, run: REMOVING }))[0]).toBe(
      'bfloo review · passed · 1 danger accepted; 1 merged migration removed'
    );
  });

  test('says what blocks alone in the verdict of a failed review, and warns under it', () => {
    const record = recordOf({ run: REMOVING, findings: [FINDINGS['column-dropped']] });

    expect(linesOf(record)[0]).toBe('bfloo review · failed · 1 danger blocks this pull request');
    expect(shown(record)).toContain('⚠ 1 migration that main has is removed here');
    expect(exitCodeOf(record)).toBe(1);
  });

  test('names a base given as a commit by its short hash', () => {
    const commit = '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c';
    const record = recordOf({ run: REMOVING, base: revision(commit, commit) });

    expect(shown(record)).toContain('⚠ 1 migration that 6d062a8 has is removed here');
  });

  test('shows the pass as a yellow badge in colour', () => {
    expect(render(renderReview(recordOf({ run: REMOVING }), {}), 16)).toContain(
      '\x1b[43m passed \x1b[49m'
    );
  });
});

describe('renderReview: a base with no migrations yet (as of 2026-12-23)', () => {
  // The run of a pull request whose base has no migrations, taken as an empty database
  const FIRST = { ...STARTED_RUN, baseTakenAsEmpty: true };

  test('says it once as a note line under the direction lines, a blank line before it and one after', () => {
    expect(linesOf(recordOf({ run: FIRST })).slice(0, 10)).toEqual([
      'bfloo review · passed · no changes found in what was checked',
      '',
      '  main aaaaaaa ──▶ feat/x bbbbbbb',
      '  from where feat/x branched off main',
      '',
      '  • main has no migrations yet: compared with an empty database',
      '',
      '  Schemas',
      '    ✓ compared (1)   public   (bfloo/config.yaml)',
      ''
    ]);
  });

  test('changes neither the verdict, the counts nor the exit code', () => {
    const findings = [FINDINGS['column-dropped']];
    const first = recordOf({ run: FIRST, findings });
    const usual = recordOf({ findings });

    expect(linesOf(first)[0]).toBe(linesOf(usual)[0]);
    expect(linesOf(first).filter((line) => line.includes('0 changes'))).toEqual(
      linesOf(usual).filter((line) => line.includes('0 changes'))
    );
    expect(exitCodeOf(first)).toBe(exitCodeOf(usual));
    expect(first.outcome).toBe(usual.outcome);
  });

  test('says nothing when the base was not taken as an empty database', () => {
    expect(shown(recordOf())).not.toContain('no migrations yet');
  });

  test('names a base given as a commit by its short hash', () => {
    const commit = '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c';
    const record = recordOf({ run: FIRST, base: revision(commit, commit) });

    expect(shown(record)).toContain(
      '• 6d062a8 has no migrations yet: compared with an empty database'
    );
  });

  test('wraps under its own text on a narrow terminal, the note mark kept', () => {
    const wrapped = render(renderReview(recordOf({ run: FIRST }), {}), 0, 40).split('\n');
    const note = wrapped.findIndex((line) => line.includes('• main has no migrations'));

    expect(wrapped.slice(note, note + 2)).toEqual([
      '  • main has no migrations yet: compared',
      '    with an empty database'
    ]);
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

  test.each([
    ['a short hash', '35e3b30'],
    ['a full hash', '35e3b30aabbccddeeff001122334455667788990']
  ])('shows a base or a head given as %s once', (_, ref) => {
    const commit = '35e3b30aabbccddeeff001122334455667788990';
    const record = recordOf({ base: revision(ref, commit), head: revision(ref, commit) });

    expect(linesOf(record)[2]).toBe('  35e3b30 ──▶ 35e3b30');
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

    expect(linesOf(record)[8]).toBe('  1 change   ✗ 1 danger   ⚠ 0 warnings   • 1 note');
  });
});

describe('renderReview: the Schemas block', () => {
  test('puts the block under the direction and above the counts, the rows’ names in one column', () => {
    const record = recordOf({
      schemas: {
        compared: ['public', 'app'],
        notCompared: ['auth', 'extensions', 'vault'],
        notFound: []
      }
    });

    expect(linesOf(record).slice(2, 10)).toEqual([
      '  main aaaaaaa ──▶ feat/x bbbbbbb',
      '  from where feat/x branched off main',
      '',
      '  Schemas',
      '    ✓ compared (2)       public · app   (bfloo/config.yaml)',
      '    – not compared (3)   auth · extensions · vault',
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
  });

  test('marks a typo on its row, says it under the block with the link, and leaves the verdict and the counts', () => {
    const record = recordOf({
      schemas: { compared: ['public'], notCompared: ['app'], notFound: ['pubic'] }
    });

    expect(linesOf(record).slice(0, 13)).toEqual([
      'bfloo review · passed · no changes found in what was checked',
      '',
      ...DIRECTION.slice(0, 2),
      '',
      '  Schemas',
      '    ✓ compared (2)       public · pubic ⚠ in no database   (bfloo/config.yaml)',
      '    – not compared (1)   app',
      '',
      "  ⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.",
      `    ${CONFIG_DOCS}`,
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says no line of a typo when every listed schema is in a database', () => {
    expect(shown(recordOf())).not.toContain('in none of the databases');
  });

  test('lists a long list of schemas not compared whole, wrapped under the first name, on a terminal 100 columns wide', () => {
    const notCompared = Array.from({ length: 24 }, (_, index) => `schema_${index + 10}`);

    const text = render(
      renderReview(recordOf({ schemas: { ...PUBLIC_ONLY, notCompared } }), {}),
      0,
      100
    );

    expect(text).toContain('· schema_33');
    expect(text.split('\n').every((line) => line.length <= 100)).toBe(true);
    expect(
      text.split('\n').filter((line) => line.startsWith('                          · '))
    ).not.toEqual([]);
  });
});

describe('renderReview: the findings', () => {
  test('tells each finding as a tree under its table, with its mark, its name, its words and its code', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    expect(shown(record, {}, undefined, acceptingFor(record.findings).accepting)).toBe(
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
        '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.',
        '',
        RULE,
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: email',
        '    reason: <why it is safe>',
        RULE,
        '',
        ACCEPT_LINE,
        DOCS_LINE,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('says the dangers in the plural in the next step, an entry for each', () => {
    const findings = [FINDINGS['column-dropped'], FINDINGS['table-dropped']];
    const record = recordOf({ findings });

    const text = shown(record, {}, undefined, acceptingFor(findings).accepting);

    expect(text).toContain(
      '  Next: fix the dangers, or accept them: add these entries to bfloo/accepted-dangers.yaml.\n'
    );
    expect(text.split('\n').filter((line) => line.startsWith('  - code:'))).toEqual([
      '  - code: column-dropped',
      '  - code: table-dropped'
    ]);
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
    const tables = linesOf(record).filter((line) => /^ {2}\w+$/.test(line) && line !== '  Schemas');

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
      '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added'
    );
  });

  test('lists the first findings and counts the rest', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const lines = linesOf(record);

    expect(lines.filter((line) => line.includes('default-removed'))).toHaveLength(SHOWN_FINDINGS);
    expect(lines).toContain('  and 2 more findings: --record <file> writes them all');
  });

  test('says the record holds the rest when the run writes it, findings and changes', () => {
    const findings = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const changes = recordOf({
      changes: Array.from({ length: SHOWN_FINDINGS + 2 }, (_, at_) => ({
        type: 'table-added' as const,
        table: at(`t${String(at_).padStart(2, '0')}`),
        tableKind: 'table' as const
      }))
    });

    expect(linesOf(findings, { record: 'r.json' })).toContain(
      '  and 2 more findings: the record holds them all'
    );
    expect(linesOf(changes, { record: 'r.json' })).toContain(
      '  and 2 more changes: the record holds them all'
    );
    expect(linesOf(findings, { comment: 'c.md' })).toContain(
      '  and 2 more findings: --record <file> writes them all'
    );
  });

  test('says one finding more than it lists in the singular', () => {
    const record = recordOf({
      findings: Array.from({ length: SHOWN_FINDINGS + 1 }, () => FINDINGS['default-removed'])
    });

    expect(linesOf(record)).toContain('  and 1 more finding: --record <file> writes them all');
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
    expect(text).toContain('and 1 more finding: --record <file> writes them all');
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
      '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to'
    );
    expect(lines).toContain(
      '                         users wait until it is done                 index-added'
    );
  });
});

describe('renderReview: the dangers the file accepts', () => {
  // A review of one danger and an index note, with an entry accepting the danger at line 5
  function acceptedReview() {
    const findings = [DANGERS['column-dropped'], FINDINGS['index-added']];
    const { accepted, accepting } = acceptingFor(findings, [entryFor('column-dropped')]);
    return { record: recordOf({ findings, accepted }), accepting };
  }

  test('passes yellow, says what it accepted and where, and marks the row with the entry', () => {
    const { record, accepting } = acceptedReview();

    expect(shown(record, {}, undefined, accepting)).toBe(
      [
        'bfloo review · passed · 1 danger accepted',
        '',
        ...DIRECTION,
        '',
        '  0 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname   dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped',
        '  └─ • i          index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added',
        '',
        DOCS_LINE,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says an earlier entry’s danger passed yellow too, accepted earlier, with a note under its row', () => {
    const findings = [DANGERS['column-dropped'], FINDINGS['index-added']];
    const { accepted, accepting } = acceptingFor(
      findings,
      [entryFor('column-dropped')],
      undefined,
      [5]
    );
    const record = recordOf({ findings, accepted });

    expect(shown(record, {}, undefined, accepting)).toBe(
      [
        'bfloo review · passed · 1 danger accepted earlier',
        '',
        ...DIRECTION,
        '',
        '  0 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname   dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:5)  column-dropped',
        '  │               the entry is older than this pull request: check that its reason still holds',
        '  └─ • i          index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added',
        '',
        DOCS_LINE,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
    expect(render(renderReview(record, {}, undefined, accepting), 16)).toContain(
      '\x1b[43m passed \x1b[49m'
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says how many of two accepted dangers are earlier, and notes only the earlier one', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingFor(
      findings,
      [entryFor('column-dropped', { line: 3 }), entryFor('table-dropped', { line: 9 })],
      undefined,
      [9]
    );

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text.split('\n')[0]).toBe(
      'bfloo review · passed · 2 dangers accepted, 1 of them earlier'
    );
    expect(text).toContain('(accepted, bfloo/accepted-dangers.yaml:3)');
    expect(text).toContain('(accepted earlier, bfloo/accepted-dangers.yaml:9)');
    expect(text.match(/the entry is older than this pull request/g)).toHaveLength(1);
  });

  test('shows the verdict as a yellow badge in colour', () => {
    const { record, accepting } = acceptedReview();

    expect(render(renderReview(record, {}, undefined, accepting), 16)).toContain(
      '\x1b[43m passed \x1b[49m'
    );
  });

  test('says nothing to do next when every danger is accepted', () => {
    const { record, accepting } = acceptedReview();

    expect(shown(record, {}, undefined, accepting)).not.toContain('Next:');
  });

  test('shows the file as the person is told it, from where bfloo runs', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted } = acceptingFor(findings, [entryFor('column-dropped', { line: 9 })]);
    const accepting: Accepting = { ...NO_ACCEPTING, file: '../bfloo/accepted-dangers.yaml' };

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text.split('\n')[0]).toBe('bfloo review · passed · 1 danger accepted');
    expect(text).toContain('(accepted, ../bfloo/accepted-dangers.yaml:9)');
  });

  test('fails with one danger blocking when another is accepted, and gives the entry of that one', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingFor(findings, [entryFor('column-dropped')]);
    const record = recordOf({ findings, accepted });

    const text = shown(record, {}, undefined, accepting);

    expect(text.split('\n')[0]).toBe('bfloo review · failed · 1 danger blocks this pull request');
    expect(text).toContain('  0 changes   ✗ 2 dangers (1 accepted)');
    expect(text).toContain(
      [
        '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.',
        '',
        RULE,
        '  - code: table-dropped',
        '    schema: public',
        '    table: users',
        '    reason: <why it is safe>',
        RULE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test('puts a note under the row of a danger an entry nearly names, and gives the entry to paste', () => {
    const findings = [DANGERS['column-dropped']];
    const entries = [entryFor('column-dropped', { keys: { column: 'nikname' }, line: 7 })];
    const { accepted, accepting } = acceptingFor(findings, entries);

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text).toContain(
      [
        '  users',
        '  └─ ✗ nickname   dropped: its data is lost  column-dropped',
        "                  bfloo/accepted-dangers.yaml:7 names 'nikname': did you mean nickname?"
      ].join('\n')
    );
    expect(text).toContain('    column: nickname');
  });

  test('says nothing of an entry that matches nothing', () => {
    const findings = [DANGERS['column-dropped']];
    const entries = [entryFor('table-dropped', { keys: { table: 'orders' } })];
    const { accepted, accepting } = acceptingFor(findings, entries);

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text).not.toContain('did you mean');
    expect(text).not.toContain('(accepted');
  });

  test('names the database in the entries to paste when the run was given one', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingFor(findings, [], 'analytics');

    const text = shown(
      recordOf({ findings, accepted, database: 'analytics' }),
      {},
      undefined,
      accepting
    );

    expect(text).toContain(
      ['    column: nickname', '    database: analytics', '    reason: <why it is safe>'].join('\n')
    );
  });

  test('makes an untrusted name, a value and a path safe, as every name is', () => {
    const finding = found('column-dropped', 'danger', 'bad\u001b[31mname', {}, at('t'));
    const { accepting } = acceptingFor([finding]);

    const text = shown(recordOf({ findings: [finding] }), {}, undefined, accepting);

    expect(text).not.toContain('\u001b');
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
        'bfloo review · passed · no destructive or risky steps found in what was checked',
        '',
        ...DIRECTION,
        '',
        '  4 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        '',
        '  + users   table added',
        '  ├─ + age     column added (integer, NOT NULL, default 0)',
        '  ├─ - email   column removed',
        '  └─ ~ id      type changed: integer to bigint; NOT NULL added; default added: 0',
        '',
        ...SCOPE,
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
          column: { name: 'email' },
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
    expect(lines).toContain('  and 2 more changes: --record <file> writes them all');
    expect(linesOf(recordOf({ changes: tables(SHOWN_FINDINGS + 1) }))).toContain(
      '  and 1 more change: --record <file> writes them all'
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

    expect(shown(record).split('\n').slice(-11)).toEqual([
      DOCS_LINE,
      '',
      SCOPE[0],
      '',
      "  Not compared: bfloo.runs (the Bfloo CLI's own table)",
      "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
      '  Not compared: geo (created by the extension postgis)',
      '',
      SCOPE[2],
      SCOPE[3],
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
    expect(lines.at(-4)).toBe('  and 2 more');
  });

  test('says nothing of left-out tables when there are none', () => {
    expect(shown(recordOf())).not.toContain('Not compared');
  });

  test('says what was checked and what was not in a review that passed or failed', () => {
    const failed = recordOf({ findings: [FINDINGS['column-dropped']] });
    const texts = [
      shown(recordOf()),
      shown(recordOf({ changes: [CHANGES['table-added']] })),
      shown(recordOf({ findings: [FINDINGS['table-renamed']] })),
      shown(failed, {}, undefined, acceptingFor(failed.findings).accepting)
    ];

    expect(texts.map((text) => text.split('\n').slice(-5))).toEqual(
      texts.map(() => [...SCOPE, ''])
    );
  });

  test('says the version the record holds, a blank line before the Checked line', () => {
    const lines = shown(recordOf({ engineVersion: '16.4' })).split('\n');
    const replayed = lines.indexOf('  Replayed on PostgreSQL 16.4.');

    expect(replayed).toBeGreaterThan(0);
    expect(lines[replayed + 1]).toBe('');
    expect(lines[replayed + 2]).toStartWith('  Checked:');
  });

  test('says where the major came from after the version, when the run says it', () => {
    const lines = render(
      renderReview(recordOf({ engineVersion: '17.4' }), {}, undefined, undefined, {
        source: say`(${asCommand('--engine-version')})`
      }),
      0
    ).split('\n');

    expect(lines).toContain('  Replayed on PostgreSQL 17.4 (--engine-version).');
  });

  test('says the variable after the version when the database given chose the major', () => {
    const lines = render(
      renderReview(recordOf({ engineVersion: '15.20' }), {}, undefined, undefined, {
        source: say`(${asVariable('BFLOO_REPLAY_DATABASE_URL')})`
      }),
      0
    ).split('\n');

    expect(lines).toContain('  Replayed on PostgreSQL 15.20 (BFLOO_REPLAY_DATABASE_URL).');
  });

  test('says the image the config gave after the version and where each came from', () => {
    const lines = render(
      renderReview(recordOf({ engineVersion: '17.12' }), {}, undefined, undefined, {
        source: say`(${asPath('bfloo/config.yaml')})`,
        image: 'supabase/postgres:17.12.0.002'
      }),
      0
    ).split('\n');

    expect(lines).toContain(
      '  Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
    );
  });

  test('ends with the note of an image not used, after the files written, with the link', () => {
    const text = render(
      renderReview(recordOf(), { record: 'out/record.json' }, undefined, undefined, {
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      }),
      0
    );

    expect(text).toEndWith(
      [
        '  Wrote the record to out/record.json.',
        `  • bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('says no word of a config, and no source, for a run that read it and replayed on the default', () => {
    // The footer only: the Schemas block above it names the config's file, as it always does
    const text = shown(recordOf()).split('Replayed on')[1] ?? '';

    expect(text).not.toContain('config');
    expect(text).not.toContain('(--engine-version)');
  });

  test('puts the version after a blank line, below the link, then the tables left out, then what was checked', () => {
    const record = recordOf({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped']],
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });
    const lines = shown(record).split('\n');
    const checked = lines.indexOf(SCOPE[0] ?? '');

    expect(lines[checked - 2]).toBe(DOCS_LINE);
    expect(lines[checked - 1]).toBe('');
    expect(lines[checked + 1]).toBe('');
    expect(lines[checked + 2]).toStartWith('  Not compared:');
    expect(lines[checked + 3]).toBe('');
    expect(lines[checked + 4]).toStartWith('  Checked:');
  });

  test('wraps the lines under themselves on a terminal 40 columns wide', () => {
    const lines = render(renderReview(recordOf(), {}), 0, 40).split('\n');

    expect(lines.slice(-9)).toEqual([
      '',
      '  Replayed on PostgreSQL 16.11.',
      '',
      '  Checked: tables, columns, constraints,',
      '  indexes and enum types.',
      '  Not checked: functions, triggers,',
      '  views, grants and 25 other kinds:',
      '  https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/how-it-works.md#not-checked',
      ''
    ]);
  });

  test('says where the files were written, after the tables left out', () => {
    const record = recordOf({
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });

    expect(
      shown(record, { comment: 'out/comment.md', record: 'record.json' }).split('\n').slice(-11)
    ).toEqual([
      '',
      SCOPE[0],
      '',
      "  Not compared: bfloo.runs (the Bfloo CLI's own table)",
      '',
      SCOPE[2],
      SCOPE[3],
      '',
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
    expect(shown(recordOf(), { summary: 'out/summary.md' })).toEndWith(
      ['', '  Wrote the summary to out/summary.md.', ''].join('\n')
    );
  });

  test('says the three files in the order of the options: comment, summary, record', () => {
    expect(
      shown(recordOf(), {
        comment: 'out/comment.md',
        summary: 'out/summary.md',
        record: 'record.json'
      })
    ).toEndWith(
      [
        '',
        '  Wrote the comment to out/comment.md.',
        '  Wrote the summary to out/summary.md.',
        '  Wrote the record to record.json.',
        ''
      ].join('\n')
    );
  });

  test('says the references the change adds and the ones unchanged, with a tree of the added ones', () => {
    const references = [referenceOf(true), referenceOf(false), referenceOf(false)];

    expect(shown(recordOf({ references })).split('\n').slice(-12)).toEqual([
      '',
      SCOPE[0],
      '',
      '  References not checked, as their schemas are not compared: 1 this change adds, 2 more unchanged',
      '    auth (1)',
      '    └─ users',
      '       └─ id',
      '          └─ public.profiles.id   foreign key profiles_id_fkey',
      '',
      SCOPE[2],
      SCOPE[3],
      ''
    ]);
  });

  test('says only what the change adds, when it leaves none unchanged', () => {
    const text = shown(recordOf({ references: [referenceOf(true)] }));

    expect(text).toContain('compared: 1 this change adds\n    auth (1)');
    expect(text).not.toContain('unchanged');
  });

  test('says the unchanged references alone, with no tree, when the change adds none', () => {
    const text = shown(recordOf({ references: [referenceOf(false), referenceOf(false)] }));

    expect(text).toContain(
      [
        '  References not checked, as their schemas are not compared: 2 unchanged',
        '',
        SCOPE[2]
      ].join('\n')
    );
    expect(text).not.toContain('auth (');
  });

  test('says no word of references when the record has none', () => {
    expect(shown(recordOf())).not.toContain('References');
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

describe('renderReview: an entry for another database, a new file and changes not committed', () => {
  const findings = [DANGERS['column-dropped']];

  // The entries of a sound file's text; a file with problems is a mistake of the spec
  function entriesOfFile(text: string): AcceptedDanger[] {
    const read = readAcceptances(text);
    if ('problems' in read) throw new Error('Expected a sound file.');
    return read.entries;
  }

  test('says under the blocked row that an entry for a database skipped it, for a run with no --db', () => {
    const entries = [entryFor('column-dropped', { database: 'analytics', line: 7 })];
    const { accepted, accepting } = acceptingFor(findings, entries);

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text).toContain(
      [
        '  users',
        '  └─ ✗ nickname   dropped: its data is lost  column-dropped',
        '                  bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this run named no database (--db)'
      ].join('\n')
    );
  });

  test('says which database the run checks when it names another', () => {
    const entries = [entryFor('column-dropped', { database: 'analytics', line: 7 })];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries,
        earlier: [],
        path: 'bfloo/accepted-dangers.yaml',
        shown: 'bfloo/accepted-dangers.yaml'
      },
      findings,
      database: 'main'
    });

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text).toContain(
      '                  bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this run checks main\n'
    );
  });

  test('says the file is new in the next step when the head commit holds none', () => {
    const { accepted, accepting } = acceptingFor(findings);

    const text = shown(recordOf({ findings, accepted }), {}, undefined, {
      ...accepting,
      newFile: true
    });

    expect(text).toContain(
      [
        '  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.',
        '',
        RULE,
        'dangers:',
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: nickname',
        '    reason: <why it is safe>',
        RULE,
        '',
        ACCEPT_LINE,
        DOCS_LINE,
        ''
      ].join('\n')
    );
  });

  test('does not say to create the file, nor show dangers:, when the commit holds it', () => {
    const { accepted, accepting } = acceptingFor(findings);

    const text = shown(recordOf({ findings, accepted }), {}, undefined, accepting);

    expect(text).not.toContain('create');
    expect(text).not.toContain('dangers:');
  });

  test.each([{ newFile: false }, { newFile: true }])(
    'never names the option that accepts at deploy (new file: $newFile)',
    ({ newFile }) => {
      const { accepted, accepting } = acceptingFor(findings);

      const text = shown(recordOf({ findings, accepted }), {}, undefined, {
        ...accepting,
        newFile
      });

      expect(text).not.toContain('--accept-danger');
      expect(text).not.toContain('at deploy');
    }
  );

  test('gives the link to how to accept a danger before the findings’ link, only with entries', () => {
    const { accepted, accepting } = acceptingFor(findings);
    const withEntries = shown(recordOf({ findings, accepted }), {}, undefined, accepting);
    const without = shown(recordOf({ findings }), {}, undefined, NO_ACCEPTING);
    const passed = shown(recordOf({ findings: [FINDINGS['column-renamed']] }));

    expect(withEntries.indexOf(ACCEPT_LINE)).toBeGreaterThan(0);
    expect(withEntries.indexOf(ACCEPT_LINE)).toBeLessThan(withEntries.indexOf(DOCS_LINE));
    expect(without).not.toContain('How to accept a danger');
    expect(passed).not.toContain('How to accept a danger');
  });

  test('sets the rules as wide as the widest entry line, at least 30 columns, dim in colour', () => {
    const wide = [found('column-dropped', 'danger', 'n'.repeat(40), { type: 'text' })];
    const { accepted, accepting } = acceptingFor(wide);
    const record = recordOf({ findings: wide, accepted });

    // `column: ` and 40 characters, and the entry's own two spaces under its dash
    const rule = `  ${'─'.repeat(2 + 'column: '.length + 40)}`;

    expect(
      shown(record, {}, undefined, accepting)
        .split('\n')
        .filter((line) => line === rule)
    ).toHaveLength(2);
    expect(render(renderReview(record, {}, undefined, accepting), 16)).toContain(
      `  \x1b[2m${'─'.repeat(50)}\x1b[22m\n`
    );
  });

  test('hints at changes not committed just above the next step, the head as named', () => {
    const { accepted, accepting } = acceptingFor(findings);

    const text = shown(recordOf({ findings, accepted }), {}, 'HEAD', {
      ...accepting,
      uncommitted: true
    });

    expect(text).toContain(
      [
        '  └─ ✗ nickname   dropped: its data is lost  column-dropped',
        '',
        '  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (HEAD bbbbbbb)',
        '',
        '  Next: fix the danger'
      ].join('\n')
    );
  });

  test('shows a head given as a hash once in the hint', () => {
    const { accepted, accepting } = acceptingFor(findings);

    const text = shown(recordOf({ findings, accepted }), {}, 'bbbbbbb', {
      ...accepting,
      uncommitted: true
    });

    expect(text).toContain('the review reads the commit (bbbbbbb)\n');
  });

  test('hints as the last line before the link when there is no next step', () => {
    const accepted = acceptingFor([DANGERS['column-dropped']], [entryFor('column-dropped')]);

    const text = shown(recordOf({ findings, accepted: accepted.accepted }), {}, undefined, {
      ...accepted.accepting,
      uncommitted: true
    });

    expect(text).not.toContain('Next:');
    expect(text).toContain(
      '\n  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (feat/x bbbbbbb)\n\n' +
        DOCS_LINE
    );
  });

  test('says nothing of uncommitted changes when there are none', () => {
    const { accepted, accepting } = acceptingFor(findings);

    expect(shown(recordOf({ findings, accepted }), {}, undefined, accepting)).not.toContain(
      'not committed'
    );
  });

  test('prints the entries with no bar, two spaces in, between two rules, never wrapped', () => {
    const wide = [found('column-dropped', 'danger', 'n'.repeat(120), { type: 'text' })];
    const { accepted, accepting } = acceptingFor(wide);

    const lines = render(
      renderReview(recordOf({ findings: wide, accepted }), {}, undefined, accepting),
      0,
      60
    ).split('\n');

    // The next step wraps at 60 columns, so the block is found by its first entry's line
    const first = lines.findIndex((line) => line.startsWith('  - code:'));

    const rule = `  ${'─'.repeat(2 + 'column: '.length + 120)}`;

    expect(lines.slice(first - 2, first + 7)).toEqual([
      '',
      rule,
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      `    column: ${'n'.repeat(120)}`,
      '    reason: <why it is safe>',
      rule,
      ''
    ]);
    expect(lines.some((line) => line.includes('│'))).toBe(false);
  });

  test('prints entries that, pasted under dangers: beside an existing entry, read back and accept the danger', () => {
    const two = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingFor(two);
    const text = shown(recordOf({ findings: two, accepted }), {}, undefined, accepting);
    const lines = text.split('\n');
    const first = lines.findIndex((line) => line === '  - code: column-dropped');
    const last = lines.findIndex((line, at) => at > first + 4 && line.endsWith('<why it is safe>'));
    const pasted = lines
      .slice(first, last + 1)
      .map((line) => line.replace('<why it is safe>', 'Unused.'));
    const file = [
      'dangers:',
      '  - code: type-changed',
      '    schema: public',
      '    table: users',
      '    column: id',
      '    from: integer',
      '    to: bigint',
      '    reason: Earlier.',
      ...pasted,
      ''
    ].join('\n');

    expect(
      matchDangers(two, entriesOfFile(file)).accepted.map(({ finding }) => finding.code)
    ).toEqual(['column-dropped', 'table-dropped']);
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

describe('renderReview: the links follow the record’s version', () => {
  test('writes every manual address at the tag of the record, none on main', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingFor(findings, [entryFor('column-dropped')]);
    const record = recordOf({
      version: '0.1.0',
      findings,
      accepted,
      schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] }
    });

    const text = render(
      renderReview(record, {}, undefined, accepting, {
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      }),
      0
    );
    const addresses = text.match(
      /github\.com\/bfloo-crew\/bfloo\/blob\/[^/\s)]+\/manual\/cli\/\S+/g
    );

    // The review reaches each link it can give: the findings, accepting a danger, the typo, the
    // note of an image not used and what is not checked (as of 2026-12-23), so a report that draws
    // none cannot pass
    expect(addresses?.length).toBe(5);
    expect(text).toContain('/v0.1.0/manual/cli/how-it-works.md#not-checked');
    expect(text).toContain('/v0.1.0/manual/cli/findings.md');
    expect(text).toContain('/v0.1.0/manual/cli/accepted-dangers.md');
    expect(text).toContain('/v0.1.0/manual/cli/config.md');
    expect(addresses?.filter((address) => !address.includes('/blob/v0.1.0/'))).toEqual([]);
    expect(text).not.toContain('/blob/main/');
  });
});
