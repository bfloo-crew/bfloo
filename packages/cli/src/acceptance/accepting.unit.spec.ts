// `acceptingOf`: what a run tells of the accepted dangers once its findings are known: the dangers
// the file accepts with their entries, the entries to paste for the rest with the database when
// told to, the near misses and skipped matches, and whether the file is new or has changes not
// committed

import { describe, expect, test } from 'bun:test';

import { FINDINGS } from '../review/review.fixtures.ts';
import { acceptingOf } from './accepting.ts';
import { DANGERS, entryFor } from './match.fixtures.ts';
import { dangerSignature } from './rules.ts';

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
        match: 'exact',
        entry: {
          path: 'bfloo/accepted-dangers.yaml',
          line: 9,
          reason: 'Copied first.',
          new: true
        }
      }
    ]);
  });

  test('matches exactly when not told otherwise, so a type change with another from is not accepted', () => {
    const entry = entryFor('type-changed', { keys: { from: 'smallint' } });

    const { accepted, accepting } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['type-changed']]
    });

    expect(accepted).toEqual([]);
    expect(accepting.nearMisses.map(({ key }) => key)).toEqual(['from']);
  });

  test('matches a type change by its final type when told to, and keeps the entry’s own from', () => {
    const entry = entryFor('type-changed', { keys: { from: 'smallint' }, line: 7 });

    const { accepted, accepting } = acceptingOf({
      file: { entries: [entry], ...FILE },
      findings: [DANGERS['type-changed']],
      matching: 'final_type'
    });

    expect(accepted).toEqual([
      {
        finding: DANGERS['type-changed'],
        match: 'final_type',
        entry: {
          path: 'bfloo/accepted-dangers.yaml',
          line: 7,
          reason: 'Unused.',
          new: true,
          from: 'smallint'
        }
      }
    ]);
    expect(accepting.entries).toEqual([]);
  });

  test('says exact, with no from, for an entry that matches exactly even when told final type', () => {
    const { accepted } = acceptingOf({
      file: { entries: [entryFor('type-changed')], ...FILE },
      findings: [DANGERS['type-changed']],
      matching: 'final_type'
    });

    expect(accepted.map(({ match, entry }) => [match, 'from' in entry])).toEqual([
      ['exact', false]
    ]);
  });

  test('says an entry is not new when what it names is among the earlier ones, and another is', () => {
    const entries = [
      entryFor('column-dropped', { line: 3 }),
      entryFor('table-dropped', { line: 9 })
    ];

    const { accepted } = acceptingOf({
      file: { entries, ...FILE, earlier: [dangerSignature(entryFor('column-dropped'))] },
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']]
    });

    expect(accepted.map(({ entry }) => [entry.line, entry.new])).toEqual([
      [3, false],
      [9, true]
    ]);
  });

  test('tells two entries on one line apart: the new one is new though it shares the old one’s line', () => {
    const entries = [
      entryFor('column-dropped', { line: 2 }),
      entryFor('table-dropped', { line: 2 })
    ];

    const { accepted } = acceptingOf({
      file: { entries, ...FILE, earlier: [dangerSignature(entryFor('column-dropped'))] },
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']]
    });

    expect(accepted.map(({ finding, entry }) => [finding.code, entry.new])).toEqual([
      ['column-dropped', false],
      ['table-dropped', true]
    ]);
  });

  test('still accepts, with no entry to paste, a danger an earlier entry accepts', () => {
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 3 })],
        ...FILE,
        earlier: [dangerSignature(entryFor('column-dropped'))]
      },
      findings: [DANGERS['column-dropped']]
    });

    expect(accepted).toHaveLength(1);
    expect(accepting.entries).toEqual([]);
  });

  test('accepts nothing by an entry the base branch has removed, and says which entry names the danger', () => {
    const signature = dangerSignature(entryFor('column-dropped'));
    const entries = [
      entryFor('column-dropped', { line: 3 }),
      entryFor('table-dropped', { line: 8 })
    ];

    const { accepted, accepting } = acceptingOf({
      file: { entries, ...FILE, earlier: [signature], withdrawn: [signature] },
      findings: [DANGERS['column-dropped'], DANGERS['table-dropped']]
    });

    expect(accepted.map(({ finding }) => finding.code)).toEqual(['table-dropped']);
    expect(accepting.removed.map(({ at, entry }) => [at, entry.line])).toEqual([[0, 3]]);
    expect(accepting.entries).toEqual([]);
  });

  test('says nothing of a removed entry that names no danger of the run', () => {
    const signature = dangerSignature(entryFor('column-dropped'));

    const { accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], ...FILE, withdrawn: [signature] },
      findings: [DANGERS['table-dropped']]
    });

    expect(accepting.removed).toEqual([]);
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
