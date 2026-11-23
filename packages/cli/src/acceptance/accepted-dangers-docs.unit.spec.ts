// A drift check: `manual/cli/accepted-dangers.md` holds the table of codes and keys of
// `DANGER_KEYS`, the messages of `MESSAGE_CASES` and no other (each message of the page is one a
// file of the case gives, and each case is on the page), and the length of a reason the file
// allows; the example files on the page are sound; the pages that tell of accepting a danger link
// to it; and the check itself, shown failing on pages that are wrong. The page's table and
// `MESSAGE_CASES` hold each other, and each case is read by the real reader, so a message
// reworded is caught; the list of cases is kept by hand, so a rule added without its case is not

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  acceptedDangersProblems,
  MESSAGE_CASES,
  messagesOf
} from './accepted-dangers-docs.fixtures.ts';
import {
  ACCEPTED_DANGERS_FILE,
  ACCEPTED_DANGERS_MAX_BYTES,
  BYTES_PER_MIB,
  DANGER_KEYS,
  KEY_TEXT,
  REASON_MAX_LENGTH
} from './constants.ts';

// The manual's CLI folder in the repository
const MANUAL = join(import.meta.dirname, '../../../../manual/cli');

// The page, read from the repository
const PAGE = readFileSync(join(MANUAL, 'accepted-dangers.md'), 'utf8');

// A page that is right: both tables, built from the code, and the length stated
const RIGHT = [
  '# Accepted dangers',
  '',
  '| Code | Keys |',
  '| ---- | ---- |',
  ...Object.entries(DANGER_KEYS).map(
    ([code, keys]) =>
      `| [\`${code}\`](findings.md#${code}) | ${keys.map((key) => `\`${key}\``).join(', ')} |`
  ),
  '',
  '| When | The message |',
  '| ---- | ----------- |',
  ...[...new Set(MESSAGE_CASES.map(({ message }) => message))].map(
    (message) => `| x | \`${message}\` |`
  ),
  '',
  `A reason has at most ${REASON_MAX_LENGTH} characters.`,
  '',
  `The file is at most ${ACCEPTED_DANGERS_MAX_BYTES / BYTES_PER_MIB} MiB.`
].join('\n');

// The YAML blocks of a page that are a whole file: they start with `dangers:` or a comment
function exampleFiles(page: string): string[] {
  return [...page.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)]
    .map((match) => match[1] ?? '')
    .filter((block) => /^(dangers:|#)/.test(block));
}

// The example files of a page that the reader refuses, each with its problems' messages
function unsoundExamples(page: string): string[][] {
  return exampleFiles(page)
    .map((file) => messagesOf(file.split('\n')))
    .filter((messages) => messages.length > 0);
}

// A page with every line that holds the text replaced by the given lines
function replacingLine(page: string, text: string, ...lines: string[]): string {
  return page
    .split('\n')
    .flatMap((line) => (line.includes(text) ? lines : [line]))
    .join('\n');
}

describe('manual/cli/accepted-dangers.md', () => {
  test('holds the codes and keys of DANGER_KEYS, the messages the reader gives, and the length', () => {
    expect(acceptedDangersProblems(PAGE, MESSAGE_CASES)).toEqual([]);
  });

  test.each(MESSAGE_CASES.map((messageCase) => ({ messageCase })))(
    'has a case that gives its message: $messageCase.name',
    ({ messageCase }) => {
      expect(messagesOf(messageCase.lines)).toContain(messageCase.message);
    }
  );

  test('has example files that are sound, with every key of the entries it shows', () => {
    expect(exampleFiles(PAGE).length).toBeGreaterThan(0);
    expect(unsoundExamples(PAGE)).toEqual([]);
  });

  test('names the file by the constant, the placeholder an entry to paste carries and exit code 4', () => {
    expect(PAGE).toContain(`\`${ACCEPTED_DANGERS_FILE}\``);
    expect(PAGE).toContain(KEY_TEXT.reason.placeholder);
    expect(PAGE).toContain('exit code `4`');
  });

  test.each([
    'README.md',
    'review.md',
    'gate.md',
    'github-action.md',
    'json.md',
    'findings.md',
    'exit-codes.md',
    'getting-started.md',
    'how-it-works.md'
  ])('is linked from %s', (name) => {
    expect(readFileSync(join(MANUAL, name), 'utf8')).toContain('accepted-dangers.md');
  });

  test('holds no date note, as a user page does not go stale by date', () => {
    expect(PAGE).not.toMatch(/as of 20\d\d/);
  });
});

describe('acceptedDangersProblems', () => {
  test('passes a page that is right', () => {
    expect(acceptedDangersProblems(RIGHT, MESSAGE_CASES)).toEqual([]);
  });

  test('refuses a page with no table of codes, and one with no table of messages', () => {
    expect(acceptedDangersProblems('# Accepted dangers\n', MESSAGE_CASES)).toEqual([
      'manual/cli/accepted-dangers.md has no table headed `| Code | Keys |`',
      'manual/cli/accepted-dangers.md has no table headed `| When | The message |`',
      `manual/cli/accepted-dangers.md: states a reason's length of [], not ${REASON_MAX_LENGTH}`,
      'manual/cli/accepted-dangers.md: states a file size limit of [] MiB, not 1'
    ]);
  });

  test('refuses a size limit that is not the limit, wherever the page states one', () => {
    const page = `${RIGHT}\nThe file is at most 2 MiB.`;

    expect(acceptedDangersProblems(page, MESSAGE_CASES)).toEqual([
      'manual/cli/accepted-dangers.md: states a file size limit of [1,2] MiB, not 1'
    ]);
  });

  test('refuses a code left out of the table of codes, and a key out of order', () => {
    const left = RIGHT.split('\n')
      .filter((line) => !line.includes('`enum-label-removed`](findings'))
      .join('\n');
    const swapped = RIGHT.replace(
      '`schema`, `table`, `column`, `from`, `to`',
      '`schema`, `table`, `to`'
    );

    expect(acceptedDangersProblems(left, MESSAGE_CASES)).toEqual([
      expect.stringContaining('the table of codes and keys is not DANGER_KEYS'),
      'manual/cli/accepted-dangers.md: does not link enum-label-removed to its section of findings.md'
    ]);
    expect(acceptedDangersProblems(swapped, MESSAGE_CASES)).toEqual([
      expect.stringContaining('the table of codes and keys is not DANGER_KEYS')
    ]);
  });

  test('refuses a code that is not linked to its section of the findings page', () => {
    const page = RIGHT.replace('(findings.md#table-dropped)', '(findings.md)');

    expect(acceptedDangersProblems(page, MESSAGE_CASES)).toEqual([
      'manual/cli/accepted-dangers.md: does not link table-dropped to its section of findings.md'
    ]);
  });

  test('refuses a message left out, one no rule gives and one listed twice', () => {
    const first = MESSAGE_CASES[0]?.message ?? '';
    const invented = '| x | `Invented.` |';
    const page = replacingLine(RIGHT, first, invented, invented);

    expect(acceptedDangersProblems(page, MESSAGE_CASES)).toEqual([
      `manual/cli/accepted-dangers.md: the table of messages does not list "${first}"`,
      'manual/cli/accepted-dangers.md: the table lists "Invented.", which no rule gives',
      'manual/cli/accepted-dangers.md: the table lists "Invented.", which no rule gives',
      'manual/cli/accepted-dangers.md: the table lists "Invented." twice'
    ]);
  });

  test('refuses a case whose file does not give its message', () => {
    const cases = [
      ...MESSAGE_CASES,
      { name: 'a sound file', lines: ['dangers: []'], message: 'x' }
    ];

    expect(acceptedDangersProblems(RIGHT, cases)).toEqual([
      'manual/cli/accepted-dangers.md: the table of messages does not list "x"',
      'manual/cli/accepted-dangers.md: the case "a sound file" does not give "x"'
    ]);
  });

  test('refuses a length that is not the limit, wherever the page states one', () => {
    const page = `${RIGHT}\nA reason is at most 400 characters.`;

    expect(acceptedDangersProblems(page, MESSAGE_CASES)).toEqual([
      `manual/cli/accepted-dangers.md: states a reason's length of [${REASON_MAX_LENGTH},${REASON_MAX_LENGTH},400], not ${REASON_MAX_LENGTH}`
    ]);
  });
});
