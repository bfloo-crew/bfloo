// `acceptingOf`, `entryBlock`, `fileLines` and `acceptingAdvice`: what a run tells of the accepted
// dangers once its findings are known: the dangers the file accepts with their entries, the entries
// to paste for the rest with the database when told to, the near misses and skipped matches,
// whether the file is new or has changes not committed, the block the entries are shown in between
// two rules, what a report says to do about the dangers nothing accepts, and the hint of changes
// not committed

import { describe, expect, test } from 'bun:test';

import type { Colours } from '@bfloo/terminal';

import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { render } from '../output/terminal.ts';
import { FINDINGS } from '../review/review.fixtures.ts';
import {
  acceptingAdvice,
  acceptingOf,
  entryBlock,
  fileLines,
  NO_ACCEPTING,
  uncommittedNote
} from './accepting.ts';
import { assembled } from './assemble.ts';

// A file at the repository's root, as `acceptedDangersOf` gives it
const FILE = {
  earlier: [],
  path: 'bfloo/accepted-dangers.yaml',
  shown: '../bfloo/accepted-dangers.yaml'
};

describe('acceptingOf', () => {
  test('gives each danger an entry accepts with the entry’s path, line and reason, new', () => {
    const entry = { ...entryFor('column-dropped', { line: 9 }), reason: 'Copied first.' };

    const { accepted } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['column-dropped']]
    });

    expect(accepted).toEqual([
      {
        finding: DANGERS['column-dropped'],
        entry: {
          path: 'bfloo/accepted-dangers.yaml',
          line: 9,
          reason: 'Copied first.',
          new: true
        }
      }
    ]);
  });

  test('says an entry is not new when its line is among the earlier ones, and another is', () => {
    const entries = [
      entryFor('column-dropped', { line: 3 }),
      entryFor('table-dropped', { line: 9 })
    ];

    const { accepted } = acceptingOf({
      file: { entries, ...FILE, earlier: [3] },
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']]
    });

    expect(accepted.map(({ entry }) => [entry.line, entry.new])).toEqual([
      [3, false],
      [9, true]
    ]);
  });

  test('still accepts, with no entry to paste, a danger an earlier entry accepts', () => {
    const { accepted, accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped', { line: 3 })], ...FILE, earlier: [3] },
      findings: [DANGERS['column-dropped']]
    });

    expect(accepted).toHaveLength(1);
    expect(accepting.entries).toEqual([]);
  });

  test('names the file as the person is shown it, not as the record holds it', () => {
    const { accepting } = acceptingOf({ file: { entries: [], ...FILE }, findings: [] });

    expect(accepting.file).toBe('../bfloo/accepted-dangers.yaml');
  });

  test('gives the entries to paste for the dangers no entry accepts, and for no other', () => {
    const findings = [
      DANGERS['column-dropped'],
      DANGERS['table-dropped'],
      FINDINGS['table-renamed']
    ];

    const { accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], ...FILE },
      findings
    });

    expect(accepting.entries.filter((line) => line.startsWith('- code:'))).toEqual([
      '- code: table-dropped'
    ]);
  });

  test('names the entry database only when told to, and matches by the run’s database', () => {
    const findings = [DANGERS['column-dropped']];
    const entries = [entryFor('column-dropped', { database: 'analytics' })];

    const matching = acceptingOf({
      file: { entries, ...FILE },
      findings,
      database: 'analytics'
    });
    const named = acceptingOf({
      file: { entries: [], ...FILE },
      findings,
      database: 'analytics',
      entryDatabase: 'analytics'
    });
    const unnamed = acceptingOf({
      file: { entries: [], ...FILE },
      findings,
      database: 'analytics'
    });

    expect(matching.accepted).toHaveLength(1);
    expect(named.accepting.entries).toContain('  database: analytics');
    expect(unnamed.accepting.entries.join('\n')).not.toContain('database');
  });

  test('gives no entry to paste when every danger is accepted', () => {
    const { accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], ...FILE },
      findings: [DANGERS['column-dropped']]
    });

    expect(accepting.entries).toEqual([]);
  });

  test('gives the near misses, an entry to paste for the same danger too', () => {
    const entry = entryFor('column-dropped', { keys: { column: 'nikname' } });

    const { accepted, accepting } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['column-dropped']]
    });

    expect(accepted).toEqual([]);
    expect(accepting.nearMisses).toHaveLength(1);
    expect(accepting.entries).toContain('  column: nickname');
  });

  test('gives nothing for no entries and no dangers', () => {
    const { accepted, accepting } = acceptingOf({
      file: { entries: [], ...FILE },
      findings: [FINDINGS['table-renamed']]
    });

    expect(accepted).toEqual([]);
    expect(accepting.entries).toEqual([]);
    expect(accepting.nearMisses).toEqual([]);
  });
});

describe('acceptingOf, the skipped matches, the new file and the uncommitted file', () => {
  test('gives the entries for another database that name a danger exactly, with the run’s database', () => {
    const entry = entryFor('column-dropped', { database: 'analytics', line: 7 });

    const { accepted, accepting } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['column-dropped']],
      database: 'main'
    });

    expect(accepted).toEqual([]);
    expect(accepting.skipped).toEqual([
      {
        finding: DANGERS['column-dropped'],
        at: 0,
        entry,
        entryDatabase: 'analytics',
        runDatabase: 'main'
      }
    ]);
  });

  test('gives none for a run whose database the entry names', () => {
    const entry = entryFor('column-dropped', { database: 'analytics' });

    const { accepting } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['column-dropped']],
      database: 'analytics'
    });

    expect(accepting.skipped).toEqual([]);
  });

  test('says the file is new only when the head commit holds none', () => {
    const none = acceptingOf({ file: { entries: [], ...FILE, exists: false }, findings: [] });
    const held = acceptingOf({ file: { entries: [], ...FILE, exists: true }, findings: [] });
    const unsaid = acceptingOf({ file: { entries: [], ...FILE }, findings: [] });

    expect(none.accepting.newFile).toBe(true);
    expect(held.accepting.newFile).toBe(false);
    expect(unsaid.accepting.newFile).toBe(false);
  });

  test('passes on whether the file has changes not committed', () => {
    const changed = acceptingOf({
      file: { entries: [], ...FILE, uncommitted: true },
      findings: []
    });
    const unsaid = acceptingOf({ file: { entries: [], ...FILE }, findings: [] });

    expect(changed.accepting.uncommitted).toBe(true);
    expect(unsaid.accepting.uncommitted).toBe(false);
  });
});

// A report whose one part is a next step and the block under it, as the report puts them
// together: each line moved in two spaces, except a line marked to stay at the margin
function reported(entries: readonly string[], newFile: boolean, colours: Colours, width?: number) {
  return render(assembled(['v'], [[['Next: x'], ...entryBlock(entries, newFile)]]), colours, width);
}

// The rule as a pipe shows it: the character repeated, from two spaces in
const rule = (width: number) => `  ${'─'.repeat(width)}`;

describe('entryBlock', () => {
  test('puts a blank line, a rule, each line as it is, a rule and a blank line', () => {
    const entries = ['- code: table-dropped', '  schema: public'];

    expect(reported(entries, false, 0)).toBe(
      `v\n\n  Next: x\n\n${rule(30)}\n  - code: table-dropped\n    schema: public\n${rule(30)}\n\n`
    );
  });

  test('draws each rule as wide as the widest line, when that is more than 30 columns', () => {
    const wide = `- code: ${'x'.repeat(40)}`;
    const text = reported(['- code: table-dropped', wide], false, 0);

    expect(text).toContain(`\n${rule(wide.length)}\n`);
    expect(text.split('\n').filter((line) => line.startsWith('  ─'))).toEqual([
      rule(wide.length),
      rule(wide.length)
    ]);
  });

  test('draws a rule of 30 columns at the narrowest, for a short entry', () => {
    const lines = reported(['- code: a'], false, 0).split('\n');

    expect(lines.filter((line) => line.includes('─'))).toEqual([rule(30), rule(30)]);
  });

  test('paints the rules dim on a terminal and the lines not at all, and a pipe has no colour', () => {
    const lines = reported(['- code: table-dropped'], false, 256).split('\n');
    const dim = `  \x1b[2m${'─'.repeat(30)}\x1b[22m`;

    expect(lines.filter((line) => line.includes('─'))).toEqual([dim, dim]);
    expect(lines).toContain('  - code: table-dropped');
    expect(reported(['- code: table-dropped'], false, 0)).not.toContain('\x1b');
  });

  test('starts a new file with dangers: at column 0, outside the margin, the entries two in', () => {
    const lines = reported(['- code: table-dropped', '  schema: public'], true, 0).split('\n');
    const first = lines.findIndex((line) => line.includes('─'));

    expect(lines.slice(first, first + 5)).toEqual([
      rule(30),
      'dangers:',
      '  - code: table-dropped',
      '    schema: public',
      rule(30)
    ]);
  });

  test('has no dangers: line unless the file is new', () => {
    expect(reported(['- code: table-dropped'], false, 0)).not.toContain('dangers:');
  });

  test('shows nothing for no entries', () => {
    expect(entryBlock([])).toEqual([]);
    expect(entryBlock([], true)).toEqual([]);
  });

  test('never wraps a line or a rule, so it is copied as it is', () => {
    const long = `- code: ${'x'.repeat(200)}`;
    const lines = reported([long], true, 0, 40).split('\n');

    const first = lines.findIndex((line) => line.includes('─'));

    expect(lines[first]).toBe(rule(long.length));
    expect(lines[first + 1]).toBe('dangers:');
    expect(lines[first + 2]).toBe(`  ${long}`);
  });
});

describe('fileLines', () => {
  test('puts each entry line two spaces in, as the file holds them', () => {
    expect(fileLines(['- code: table-dropped', '  schema: public'], false)).toEqual([
      '  - code: table-dropped',
      '    schema: public'
    ]);
  });

  test('starts a new file with dangers: at column 0', () => {
    expect(fileLines(['- code: table-dropped'], true)).toEqual([
      'dangers:',
      '  - code: table-dropped'
    ]);
  });

  test('is nothing for no entries', () => {
    expect(fileLines([], true)).toEqual([]);
  });
});

describe('acceptingAdvice', () => {
  const entries = ['- code: column-dropped', '  schema: public'];
  const base = { ...NO_ACCEPTING, entries };
  const links =
    'How to accept a danger: https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/accepted-dangers.md';

  // The advice as a report prints it, in a pipe
  const printed = (advice: ReturnType<typeof acceptingAdvice>) =>
    render(assembled(['v'], [advice]), 0);

  test('tells a review the next step, the block and the link, and never the option', () => {
    const text = printed(acceptingAdvice('review', 1, base));

    expect(text).toBe(
      [
        'v',
        '',
        '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.',
        '',
        rule(30),
        '  - code: column-dropped',
        '    schema: public',
        rule(30),
        '',
        `  ${links}`,
        ''
      ].join('\n')
    );
    expect(text).not.toContain('--accept-danger');
  });

  test('tells a gate the same, in a pull request, and the way at deploy before the link', () => {
    expect(printed(acceptingAdvice('gate', 2, base))).toBe(
      [
        'v',
        '',
        '  Next: fix the dangers, or accept them: add these entries to bfloo/accepted-dangers.yaml in a pull request.',
        '',
        rule(30),
        '  - code: column-dropped',
        '    schema: public',
        rule(30),
        '',
        '  Or accept them at deploy, in a job a person approved: bfloo gate --accept-danger',
        `  ${links}`,
        ''
      ].join('\n')
    );
  });

  test('says to create the file and shows it whole when the head commit holds none', () => {
    const text = printed(acceptingAdvice('review', 1, { ...base, newFile: true }));

    expect(text).toContain(
      '  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.'
    );
    expect(text).toContain(`${rule(30)}\ndangers:\n  - code: column-dropped\n`);
  });

  test('keeps a gate’s deploy line, with no block and no link, when there are no entries', () => {
    const text = printed(acceptingAdvice('gate', 1, NO_ACCEPTING));

    expect(text).toBe(
      [
        'v',
        '',
        '  Next: fix the danger.',
        '  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger',
        ''
      ].join('\n')
    );
  });

  test('is the fix alone for a review with no entries, never naming an entry or the option', () => {
    const text = printed(acceptingAdvice('review', 2, NO_ACCEPTING));

    expect(text).toBe('v\n\n  Next: fix the dangers.\n');
  });

  test('names the file as it is shown from where bfloo runs', () => {
    const text = printed(
      acceptingAdvice('review', 1, { ...base, file: '../bfloo/accepted-dangers.yaml' })
    );

    expect(text).toContain('add this entry to ../bfloo/accepted-dangers.yaml.');
  });
});

describe('uncommittedNote', () => {
  test('says the review reads the commit, the head as the report names it', () => {
    const note = uncommittedNote(
      { ...NO_ACCEPTING, uncommitted: true },
      'review',
      'HEAD',
      '751f309'
    );

    expect(render(note, 0)).toBe(
      '• bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (HEAD 751f309)\n'
    );
  });

  test('says the gate reads it, the file as the person is shown it', () => {
    const accepting = {
      ...NO_ACCEPTING,
      file: '../bfloo/accepted-dangers.yaml',
      uncommitted: true
    };

    expect(render(uncommittedNote(accepting, 'gate', 'main', '751f309'), 0)).toContain(
      '• ../bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (main 751f309)'
    );
  });

  test('says nothing when nothing is uncommitted', () => {
    expect(uncommittedNote(NO_ACCEPTING, 'review', 'HEAD', '751f309')).toEqual([]);
  });
});
