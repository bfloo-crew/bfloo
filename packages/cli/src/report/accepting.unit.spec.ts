// `acceptingOf` and `entryBlock`: what a run tells of the accepted dangers once its findings are
// known: the dangers the file accepts with their entries, the entries to paste for the rest with
// the database when told to, the near misses and skipped matches, whether the file is new or has
// changes not committed, the block the entries are shown in and the hint of changes not committed

import { describe, expect, test } from 'bun:test';

import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { render } from '../output/terminal.ts';
import { FINDINGS } from '../review/review.fixtures.ts';
import { acceptingOf, entryBlock, NO_ACCEPTING, uncommittedNote } from './accepting.ts';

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

describe('entryBlock', () => {
  test('puts a blank line before and after, and each line as it is', () => {
    const lines = entryBlock(['- code: table-dropped', '  schema: public']);

    expect(render(lines, 0)).toBe('\n- code: table-dropped\n  schema: public\n\n');
  });

  test('shows no bar and no colour on a line, a terminal and a pipe alike', () => {
    const lines = entryBlock(['- code: table-dropped']);

    expect(render(lines, 256)).toBe('\n- code: table-dropped\n\n');
  });

  test('shows nothing for no entries', () => {
    expect(entryBlock([])).toEqual([]);
  });

  test('never wraps a line, so it is copied as it is', () => {
    const text = render(entryBlock([`- code: ${'x'.repeat(200)}`]), 0, 40);

    expect(text.split('\n')).toEqual(['', `- code: ${'x'.repeat(200)}`, '', '']);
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
