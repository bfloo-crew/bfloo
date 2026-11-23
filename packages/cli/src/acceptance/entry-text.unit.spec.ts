// `entryLines`: the entries to paste for the dangers of a run, their keys in the order of the
// file's table, the database when the run has one, and each read back through `readAcceptances` as an
// entry that accepts the finding it was written for, whatever the names hold

import { describe, expect, test } from 'bun:test';

import type { Finding } from '../findings/types.ts';
import { at, found, foundEnum } from '../review/review.fixtures.ts';
import { DANGER_KEYS } from './constants.ts';
import { entryLines } from './entry-text.ts';
import { isDangerCode } from './finding-keys.ts';
import { DANGERS } from './match.fixtures.ts';
import { matchDangers } from './match.ts';
import { readAcceptances } from './read.ts';

// The seven codes a file can accept
const CODES = Object.keys(DANGER_KEYS).filter(isDangerCode);

// The lines of entries as the file holds them: under `dangers:`, each indented as a list item is,
// the reason filled in as a person would
function fileOf(lines: readonly string[]): string {
  const filled = lines.map((line) => line.replace('<why it is safe>', 'Checked by hand.'));
  return ['dangers:', ...filled.map((line) => `  ${line}`), ''].join('\n');
}

// The entries a finding's lines read back as; the lines are a spec's own, so a file that has
// problems is a bug and throws
function readBack(lines: readonly string[], databases?: readonly string[]) {
  const read = readAcceptances(fileOf(lines), databases);
  if ('problems' in read) throw new Error(JSON.stringify(read.problems));
  return read.entries;
}

describe('entryLines', () => {
  test('writes a column dropped as the entry of the plan, the reason left to write', () => {
    expect(entryLines([DANGERS['column-dropped']])).toEqual([
      '- code: column-dropped',
      '  schema: public',
      '  table: users',
      '  column: nickname',
      '  reason: <why it is safe>'
    ]);
  });

  test('writes a type change with its two types, in the order of the table of keys', () => {
    expect(entryLines([DANGERS['type-changed']])).toEqual([
      '- code: type-changed',
      '  schema: public',
      '  table: users',
      '  column: id',
      '  from: integer',
      '  to: bigint',
      '  reason: <why it is safe>'
    ]);
  });

  test('writes an enum label removed with the type’s schema and name', () => {
    expect(entryLines([DANGERS['enum-label-removed']])).toEqual([
      '- code: enum-label-removed',
      '  schema: public',
      '  enum: status',
      '  label: ARCHIVED',
      '  reason: <why it is safe>'
    ]);
  });

  test('writes the database after the keys and before the reason when the run has one', () => {
    expect(entryLines([DANGERS['table-dropped']], 'analytics')).toEqual([
      '- code: table-dropped',
      '  schema: public',
      '  table: users',
      '  database: analytics',
      '  reason: <why it is safe>'
    ]);
  });

  test('writes one entry for each danger, in the findings’ order, none for the rest', () => {
    const lines = entryLines([
      DANGERS['table-dropped'],
      found('column-renamed', 'warning', 'name', { before: 'a', after: 'name' }),
      DANGERS['not-null-added']
    ]);

    expect(lines.filter((line) => line.startsWith('- code:'))).toEqual([
      '- code: table-dropped',
      '- code: not-null-added'
    ]);
  });

  test('writes nothing for no danger', () => {
    expect(entryLines([])).toEqual([]);
    expect(entryLines([found('default-removed', 'note', 'a', { before: '1' })])).toEqual([]);
  });

  test('writes nothing for a type change that is no danger', () => {
    expect(
      entryLines([found('type-changed', 'warning', 'id', { before: 'integer', after: 'bigint' })])
    ).toEqual([]);
  });
});

describe('entryLines read back', () => {
  test.each(CODES.map((code) => ({ code })))(
    'reads the $code entry back as an entry that accepts its finding',
    ({ code }) => {
      const finding = DANGERS[code];

      const entries = readBack(entryLines([finding]));

      expect(matchDangers([finding], entries).accepted).toHaveLength(1);
      expect(entries[0]?.reason).toBe('Checked by hand.');
    }
  );

  test('reads every entry of several dangers back, each accepting its own finding', () => {
    const findings = CODES.map((code) => DANGERS[code]);

    const entries = readBack(entryLines(findings));

    expect(matchDangers(findings, entries).accepted).toHaveLength(findings.length);
  });

  test('reads the database back, so the entry accepts the finding in that database only', () => {
    const finding = DANGERS['column-dropped'];

    const entries = readBack(entryLines([finding], 'analytics'), ['analytics']);

    expect(matchDangers([finding], entries, 'analytics').accepted).toHaveLength(1);
    expect(matchDangers([finding], entries, 'main').accepted).toHaveLength(0);
  });

  // Names that YAML would read as something else, or that hold what a hand-made quote would break
  const AWKWARD = [
    { kind: 'a name of digits', name: '5432' },
    { kind: 'a name that is a boolean', name: 'true' },
    { kind: 'a name that is null', name: 'null' },
    { kind: 'a name with a colon and a hash', name: 'a: b #c' },
    { kind: 'a name with both quotes', name: `it's "odd"` },
    { kind: 'a name with a leading dash', name: '- x' },
    { kind: 'a name with a leading space', name: ' padded ' },
    { kind: 'a name with a capital and a dot', name: 'My.Name' },
    { kind: 'a name that holds a line break', name: 'two\nlines' },
    { kind: 'a name with a tab and a control character', name: 'tab\there\u0007' },
    { kind: 'a name that is a brace', name: '{x}' },
    { kind: 'a name that starts with an at sign', name: '@x' },
    { kind: 'a name with an emoji', name: 'tabelle-é-✓' }
  ];

  test.each(AWKWARD)('reads $kind back as the same text', ({ name }) => {
    const finding: Finding = found('column-dropped', 'danger', name, {}, at(name, name));

    const entries = readBack(entryLines([finding]));

    expect(entries[0]?.keys).toEqual({ schema: name, table: name, column: name });
    expect(matchDangers([finding], entries).accepted).toHaveLength(1);
  });

  test.each(AWKWARD)('reads an enum label of $kind back as the same text', ({ name }) => {
    const finding = foundEnum(
      'enum-label-removed',
      'danger',
      { label: name },
      {
        namespace: name,
        name
      }
    );

    const entries = readBack(entryLines([finding]));

    expect(matchDangers([finding], entries).accepted).toHaveLength(1);
  });

  test.each([{ name: '---' }, { name: '...' }])(
    'reads a table named $name back as the same name, on one line',
    ({ name }) => {
      const finding: Finding = found('table-dropped', 'danger', null, {}, at(name));

      const lines = entryLines([finding]);
      const entries = readBack(lines);

      expect(lines).toHaveLength(4);
      expect(entries[0]?.keys).toEqual({ schema: 'public', table: name });
      expect(matchDangers([finding], entries).accepted).toHaveLength(1);
    }
  );

  test('never spreads an entry’s value over two lines', () => {
    const finding = found('column-dropped', 'danger', 'a\nb', {}, at('c\nd'));

    const lines = entryLines([finding]);

    expect(lines.filter((line) => !line.startsWith('- ') && !line.startsWith('  '))).toEqual([]);
    expect(lines).toHaveLength(5);
  });
});
