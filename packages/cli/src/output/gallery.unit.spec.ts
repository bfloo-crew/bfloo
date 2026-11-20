// A small gallery of the design's mockups (feature 2b), built from the shared pieces and compared
// whole, as plain text and in 16 colours, so a command that switches to the pieces can rely on
// what they look like together: the review's verdict, direction, counts and a two-item tree, then
// the next step and a footer, under a verdict that wraps like a terminal's

import { describe, expect, test } from 'bun:test';

import { asPath } from '@bfloo/words';

import { countsLine } from './counts.ts';
import { directionLines } from './direction.ts';
import { footerLines } from './footer.ts';
import { indented } from './layout.ts';
import { urlLink } from './links.ts';
import { nextStep } from './next-step.ts';
import { render } from './terminal.ts';
import { tree } from './tree.ts';
import type { Text } from './types.ts';
import { verdictLine } from './verdict.ts';

// The manual's page for the findings
const FINDINGS = 'https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md';

// A failed review as the design draws it: the verdict, the direction, the counts, a table with a
// danger and a note, what to do, a link, and a left-out table, each part moved in by the report
const REVIEW: Text = [
  verdictLine('review', { label: 'failed', tone: 'red' }, ['1 danger blocks this pull request']),
  [],
  ...directionLines({
    from: { name: 'main', commit: '6d062a8' },
    to: { name: 'drop-nickname', commit: '751f309' },
    kind: 'change',
    note: 'from where drop-nickname branched off main'
  }).map((line) => indented(line, 2)),
  [],
  indented(
    countsLine([
      { count: 2, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger' },
      { mark: 'warn', count: 0, singular: 'warning' },
      { mark: 'note', count: 1, singular: 'note' }
    ]),
    2
  ),
  [],
  ...tree([
    {
      name: 'users',
      children: [
        {
          mark: 'fail',
          name: 'nickname',
          text: ['dropped: its data is lost'],
          code: 'column-dropped'
        },
        {
          mark: 'note',
          name: 'users_email_idx',
          text: [
            'index added: writes to users wait while it is built, unless it is built CONCURRENTLY'
          ],
          code: 'index-added'
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  indented(nextStep(['fix the danger, or have a person accept it at deploy.']), 2),
  indented(['What each finding means: ', urlLink(FINDINGS)], 2),
  [],
  ...footerLines([
    ['Not compared: ', asPath('drizzle.__drizzle_migrations'), " (Drizzle's own table)"]
  ]).map((line) => indented(line, 2))
];

describe('the gallery', () => {
  test('reads as the design says in a pipe: the same layout, no colour, no wrapping, labels as dots', () => {
    expect(render(REVIEW, 0)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname          dropped: its data is lost  column-dropped',
        '  └─ • users_email_idx   index added: writes to users wait while it is built, unless it is built CONCURRENTLY  index-added',
        '',
        '  Next: fix the danger, or have a person accept it at deploy.',
        `  What each finding means: ${FINDINGS}`,
        '',
        "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        ''
      ].join('\n')
    );
  });

  test('reads as the design says on a terminal 80 columns wide: the codes at the edge, the text wrapped under itself with the branch kept', () => {
    expect(render(REVIEW, 0, 80)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname          dropped: its data is lost                column-dropped',
        '  └─ • users_email_idx   index added: writes to users wait while it is built,',
        '                         unless it is built CONCURRENTLY             index-added',
        '',
        '  Next: fix the danger, or have a person accept it at deploy.',
        '  What each finding means:',
        `  ${FINDINGS}`,
        '',
        "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        ''
      ].join('\n')
    );
  });

  test('is painted in 16 colours: bold names, dim commits, codes and footer, red mark, badge, link', () => {
    expect(render(REVIEW, 16, 80, true)).toBe(
      [
        '\x1b[1mbfloo review\x1b[22m \x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m 1 danger blocks this pull request',
        '',
        '  \x1b[1mmain\x1b[22m \x1b[2m6d062a8\x1b[22m ──▶ \x1b[1mdrop-nickname\x1b[22m \x1b[2m751f309\x1b[22m',
        '  \x1b[2mfrom where drop-nickname branched off main\x1b[22m',
        '',
        '  2 changes   \x1b[31m✗\x1b[39m 1 danger   \x1b[2m⚠ 0 warnings\x1b[22m   \x1b[90m•\x1b[39m 1 note',
        '',
        '  \x1b[1musers\x1b[22m',
        '  \x1b[2m├─ \x1b[22m\x1b[31m✗\x1b[39m \x1b[1mnickname\x1b[22m          dropped: its data is lost                \x1b[2mcolumn-dropped\x1b[22m',
        '  \x1b[2m└─ \x1b[22m\x1b[90m•\x1b[39m \x1b[1musers_email_idx\x1b[22m   index added: writes to users wait while it is built,',
        '                         unless it is built CONCURRENTLY             \x1b[2mindex-added\x1b[22m',
        '',
        '  Next: fix the danger, or have a person accept it at deploy.',
        '  What each finding means:',
        `  \x1b]8;;${FINDINGS}\x1b\\\x1b[4m\x1b[34m${FINDINGS}\x1b[39m\x1b[24m\x1b]8;;\x1b\\`,
        '',
        "  \x1b[2mNot compared: \x1b[22m\x1b[36mdrizzle.__drizzle_migrations\x1b[39m\x1b[2m (Drizzle's own table)\x1b[22m",
        ''
      ].join('\n')
    );
  });
});
