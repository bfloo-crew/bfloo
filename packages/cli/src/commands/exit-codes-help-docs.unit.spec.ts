// A drift check: every exit code a command's help lists (and `bfloo --help`'s) has a row in the
// command's own page and in `manual/cli/exit-codes.md`, which names the command there, and no help
// lists the crash's 3; and the check itself, shown failing on pages that are wrong

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BFLOO_EXIT_CODES } from '../program/constants.ts';
import { helpExitCodesProblems } from './exit-codes-help-docs.fixtures.ts';
import { COMMANDS } from './registry.ts';

// The manual's CLI folder in the repository
const MANUAL = join(import.meta.dirname, '../../../../manual/cli');

// The text of exit-codes.md, read once
const ALL = readFileSync(join(MANUAL, 'exit-codes.md'), 'utf8');

// A command page with an Exit codes section of the rows given, and a section after it
const pageOf = (...rows: string[]) =>
  [
    '# `bfloo sample`',
    '',
    '## Exit codes',
    '',
    '| Code | When |',
    '| --- | --- |',
    ...rows,
    '',
    '## After',
    '| `9` | x |'
  ].join('\n');

// An exit-codes.md that names `sample` on each of its rows but the wrong call's
const ALL_RIGHT = [
  '| `0` | `sample` did it |',
  '| `1` | `sample` failed |',
  '| `2` | a wrong call |'
].join('\n');

// What a help lists for `sample`
const LISTED = [
  [0, 'done'],
  [1, 'failed'],
  [2, 'a wrong call']
] as const;

describe('the exit codes of a help against the manual', () => {
  test.each([...COMMANDS].map(([name, command]) => ({ name, command })))(
    'lists for $name only codes its page and exit-codes.md hold, and never 3',
    ({ name, command }) => {
      const own = readFileSync(join(MANUAL, `${name}.md`), 'utf8');

      expect(helpExitCodesProblems(name, command.exitCodes, { own, all: ALL })).toEqual([]);
    }
  );

  test('lists for bfloo itself only codes exit-codes.md holds, and never 3', () => {
    expect(helpExitCodesProblems('bfloo', BFLOO_EXIT_CODES, { own: undefined, all: ALL })).toEqual(
      []
    );
  });

  test('passes pages that hold every code, the wrong call unnamed', () => {
    const own = pageOf('| `0` | x |', '| `1` | x |', '| `2` | x |', '| `3` | x |');

    expect(helpExitCodesProblems('sample', LISTED, { own, all: ALL_RIGHT })).toEqual([]);
  });

  test('refuses a code the command page has no row for, a later section not counting', () => {
    const own = pageOf('| `0` | x |', '| `2` | x |');

    expect(
      helpExitCodesProblems('sample', [...LISTED, [9, 'later']], { own, all: ALL_RIGHT })
    ).toEqual([
      'manual/cli/sample.md: the Exit codes table has no row for 1',
      'manual/cli/sample.md: the Exit codes table has no row for 9',
      'manual/cli/exit-codes.md: the table has no row for 9'
    ]);
  });

  test('refuses a code exit-codes.md lacks, and a row that does not name the command', () => {
    const own = pageOf('| `0` | x |', '| `1` | x |', '| `2` | x |');
    const all = ['| `0` | `other` did it |', '| `2` | x |'].join('\n');

    expect(helpExitCodesProblems('sample', LISTED, { own, all })).toEqual([
      'manual/cli/exit-codes.md: the row for 0 does not name `sample`',
      'manual/cli/exit-codes.md: the table has no row for 1'
    ]);
  });

  test('refuses a help that lists the crash', () => {
    const own = pageOf('| `3` | x |');

    expect(
      helpExitCodesProblems('sample', [[3, 'a crash']], { own, all: '| `3` | `sample` |' })
    ).toEqual(["`bfloo sample`'s help lists 3, the crash, which no help lists"]);
  });

  test('refuses a command page with no Exit codes section, once for the page', () => {
    expect(
      helpExitCodesProblems('sample', LISTED, { own: '# `bfloo sample`', all: ALL_RIGHT })
    ).toEqual(["manual/cli/sample.md: no '## Exit codes' section"]);
  });
});
