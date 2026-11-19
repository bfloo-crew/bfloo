// A drift check: the table of `manual/cli/exit-codes.md` lists exactly the codes `bfloo` can exit
// with, the ones of `ExitCode` and the ones a signal gives (main.ts), so a code added or removed is
// caught here; and the check itself, shown failing on pages that are wrong

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CODES_HEADER, exitCodesProblems } from './exit-codes-docs.fixtures.ts';

// The page's path in the repository
const PAGE_PATH = join(import.meta.dirname, '../../../../manual/cli/exit-codes.md');

// A page that is right: every code, and the signals named
const RIGHT = [
  '# Exit codes',
  '',
  '| Code  | When    |',
  '| ----- | ------- |',
  ...['0', '1', '2', '3', '4'].map((code) => `| \`${code}\`   | x       |`),
  '| `130` | SIGINT  |',
  '| `143` | SIGTERM |',
  '| `129` | SIGHUP  |'
];

describe('manual/cli/exit-codes.md', () => {
  test('lists exactly the codes bfloo can exit with', () => {
    expect(exitCodesProblems(readFileSync(PAGE_PATH, 'utf8'))).toEqual([]);
  });

  test('passes a page that lists every code and names every signal', () => {
    expect(exitCodesProblems(RIGHT.join('\n'))).toEqual([]);
  });

  test('refuses a page with no table', () => {
    expect(exitCodesProblems('# Exit codes\n')).toEqual([
      `manual/cli/exit-codes.md has no table headed \`${CODES_HEADER}\``
    ]);
  });

  test('refuses a code left out, an invented one and one listed twice', () => {
    const page = RIGHT.filter((line) => !line.startsWith('| `4`'))
      .concat('| `5`   | x       |', '| `1`   | x       |')
      .join('\n');

    expect(exitCodesProblems(page)).toEqual([
      'manual/cli/exit-codes.md: the table does not list 4, an exit code',
      'manual/cli/exit-codes.md: the table lists "5", which is not an exit code',
      'manual/cli/exit-codes.md: the table lists 1 twice'
    ]);
  });

  test('refuses a signal the page does not name', () => {
    const page = RIGHT.join('\n').replace('SIGHUP', 'hang-up');

    expect(exitCodesProblems(page)).toEqual(['manual/cli/exit-codes.md: does not name SIGHUP']);
  });
});
