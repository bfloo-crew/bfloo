// A drift check: the Options table of each command's page in the manual (`manual/cli/<command>.md`)
// lists exactly the options the command's help lists, each with the value and the `required` the
// command declares, so an option added, renamed, removed or made required is caught here; and the
// check itself, shown failing on pages that are wrong

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OPTIONS_HEADER, optionsProblems } from './options-docs.fixtures.ts';
import { COMMANDS } from './registry.ts';

// The manual's CLI folder in the repository
const MANUAL = join(import.meta.dirname, '../../../../manual/cli');

// A command with one option of each kind, and a table that is right for it
const SAMPLE = {
  summary: 'A sample',
  examples: ['bfloo sample --from main'],
  exitCodes: [[0, 'done']],
  options: {
    from: { type: 'string', value: 'ref', description: 'Where from', required: true },
    to: { type: 'string', description: 'Where to' },
    yes: { type: 'boolean', short: 'y', description: 'Take the guesses' }
  },
  run: async () => ({ exitCode: 0 as const, stdout: [], stderr: [] })
} as const;

// A page for SAMPLE, its table made of the rows given
const pageOf = (...rows: string[]) =>
  [
    '# `bfloo sample`',
    '',
    '| Option         | Value     | Default  | What it does |',
    '| -------------- | --------- | -------- | ------------ |',
    ...rows,
    '',
    'After.'
  ].join('\n');

// The rows that are right for SAMPLE, then the help's own, padded as Prettier pads a table
const RIGHT = [
  '| `--from`       | `<ref>`   | required | x            |',
  '| `--to`         | `<value>` | `main`   | x            |',
  '| `-y`, `--yes`  |           |          | x            |',
  '| `-h`, `--help` |           |          | x            |'
];

describe('the Options table of a command page', () => {
  test.each([...COMMANDS].map(([name, command]) => ({ name, command })))(
    'in the page of $name lists the options of its help, as the command declares them',
    ({ name, command }) => {
      const page = readFileSync(join(MANUAL, `${name}.md`), 'utf8');

      expect(optionsProblems(name, command, page)).toEqual([]);
    }
  );

  test('passes a table that is right, the short form before or after the long one', () => {
    const swapped = RIGHT.map((row) => row.replace('`-y`, `--yes`', '`--yes`, `-y`'));

    expect([
      optionsProblems('sample', SAMPLE, pageOf(...RIGHT)),
      optionsProblems('sample', SAMPLE, pageOf(...swapped))
    ]).toEqual([[], []]);
  });

  test('refuses a page with no table', () => {
    expect(optionsProblems('sample', SAMPLE, '# `bfloo sample`\n')).toEqual([
      `manual/cli/sample.md has no table headed \`${OPTIONS_HEADER}\``
    ]);
  });

  test('refuses an option left out, one that does not exist, and one listed twice', () => {
    const rows = [
      ...RIGHT.filter((row) => !row.includes('--to')),
      '| `--bogus` | | | x |',
      '| `--from` | `<ref>` | required | x |'
    ];

    expect(optionsProblems('sample', SAMPLE, pageOf(...rows))).toEqual([
      'manual/cli/sample.md: lists --bogus, which `bfloo sample` does not have',
      'manual/cli/sample.md: lists an option twice',
      'manual/cli/sample.md: does not list --to, which `bfloo sample` has'
    ]);
  });

  test('refuses a wrong short form, Value and required', () => {
    const rows = [
      '| `--from` | `<value>` | | x |',
      '| `--to` | | required | x |',
      '| `--yes` | | | x |',
      '| `-h`, `--help` | | | x |'
    ];

    expect(optionsProblems('sample', SAMPLE, pageOf(...rows))).toEqual([
      'manual/cli/sample.md: --from has Value "`<value>`", the help\'s is "`<ref>`"',
      'manual/cli/sample.md: --from is required but its Default is not "required"',
      'manual/cli/sample.md: --to has Value "", the help\'s is "`<value>`"',
      'manual/cli/sample.md: --to is not required but its Default is "required"',
      "manual/cli/sample.md: --yes has the short form none, the command's is y"
    ]);
  });
});
