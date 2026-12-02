// `renderProblems`: a file's problems drawn as an error: its heading with the count, each problem
// numbered with its place, message and fix, those past the limit counted, and the next step with
// the link to every option

import { describe, expect, test } from 'bun:test';

import { asKey, asTyped, say } from '@bfloo/words';

import type { Problem } from '../lib/problems.ts';
import { type ProblemDocs, renderProblems } from './problem-list.ts';
import { render } from './terminal.ts';

// The page that tells every option, as a test link, and the words that lead to it
const DOCS: ProblemDocs = {
  see: 'See every config option:',
  url: 'https://example.test/config.md'
};

// A problem with a key path and a fix of two lines
const UNKNOWN: Problem = {
  line: 5,
  column: 5,
  path: 'environments.local.env_file',
  message: say`Unknown key ${asTyped(asKey('env_file'))}: did you mean ${asKey('env_files')}?`,
  fix: ['env_files:', '  - .env']
};

// A problem with a key path and no fix
const PORT: Problem = {
  line: 9,
  column: 7,
  path: 'environments.local.connections.main.port',
  message: ['The port is a number, such as 5432: "5432" in quotes is text.']
};

// A problem in the text itself, with no key path and no fix
const BRACKET: Problem = { line: 3, column: 1, message: ['A [ is never closed.'] };

// Problems on lines 1 to `count`, each saying only that it is wrong
function wrongLines(count: number): Problem[] {
  return Array.from({ length: count }, (_, index) => ({
    line: index + 1,
    column: 1,
    message: ['Wrong.']
  }));
}

describe('renderProblems', () => {
  test('draws the designed layout: heading, numbered problems, the fix, the next step', () => {
    const text = render(renderProblems('bfloo/config.yaml', [UNKNOWN, PORT], DOCS), 0);

    expect(text).toBe(
      [
        '✗ bfloo/config.yaml has 2 problems',
        '',
        '  1  bfloo/config.yaml:5:5  environments.local.env_file',
        "     Unknown key 'env_file': did you mean env_files?",
        '     Fix:',
        '     │ env_files:',
        '     │   - .env',
        '',
        '  2  bfloo/config.yaml:9:7  environments.local.connections.main.port',
        '     The port is a number, such as 5432: "5432" in quotes is text.',
        '',
        '  Next: put them right in bfloo/config.yaml.',
        '  See every config option: https://example.test/config.md',
        ''
      ].join('\n')
    );
  });

  test('says one problem in the singular, and the next step for it', () => {
    const lines = render(renderProblems('bfloo/config.yaml', [BRACKET], DOCS), 0).split('\n');

    expect([lines[0], lines.at(-3), lines.at(-2)]).toEqual([
      '✗ bfloo/config.yaml has 1 problem',
      '  Next: put it right in bfloo/config.yaml.',
      '  See every config option: https://example.test/config.md'
    ]);
  });

  test('draws a problem with no key path as its place alone', () => {
    const text = render(renderProblems('x.yaml', [BRACKET], DOCS), 0);

    expect(text.split('\n').slice(2, 4)).toEqual(['  1  x.yaml:3:1', '     A [ is never closed.']);
  });

  test('marks the file and the place as paths, the key path and each key as keys', () => {
    const [heading, , place, message] = renderProblems('bfloo/config.yaml', [UNKNOWN], DOCS);

    expect([heading?.slice(-2), place?.slice(-3), message?.slice(-5)]).toEqual([
      [
        { text: 'bfloo/config.yaml', style: 'path' },
        { text: ' has 1 problem', style: 'heading' }
      ],
      [
        { text: 'bfloo/config.yaml:5:5', style: 'path' },
        '  ',
        { text: 'environments.local.env_file', style: 'key' }
      ],
      [
        "Unknown key '",
        { text: 'env_file', style: 'key' },
        "': did you mean ",
        { text: 'env_files', style: 'key' },
        '?'
      ]
    ]);
  });

  test('keeps the alignment under two-digit numbers', () => {
    const lines = render(renderProblems('x', wrongLines(12), DOCS), 0).split('\n');

    expect(lines.slice(2, 5)).toEqual(['  1   x:1:1', '      Wrong.', '']);
    expect(lines.slice(-6, -4)).toEqual(['  12  x:12:1', '      Wrong.']);
  });

  test('wraps a long message under itself, never under the number', () => {
    const message = Array.from({ length: 12 }, () => 'word').join(' ');
    const problem: Problem = { line: 1, column: 1, message: [message] };

    const lines = render(renderProblems('x', [problem], DOCS), 0, 30).split('\n');

    expect(lines.slice(2, 5)).toEqual([
      '  1  x:1:1',
      '     word word word word word',
      '     word word word word word'
    ]);
  });

  test('never wraps a fix, as it is copied', () => {
    const long = `url: { env: ${'A'.repeat(60)} }`;
    const problem: Problem = { line: 1, column: 1, message: ['Wrong.'], fix: [long] };

    const lines = render(renderProblems('x', [problem], DOCS), 0, 30).split('\n');

    expect(lines.slice(3, 6)).toEqual(['     Wrong.', '     Fix:', `     │ ${long}`]);
  });

  test('shows twenty problems and counts the rest, the heading counting them all', () => {
    const lines = render(renderProblems('x', wrongLines(27), DOCS), 0).split('\n');

    expect(lines[0]).toBe('✗ x has 27 problems');
    expect(lines.slice(-7)).toEqual([
      '      Wrong.',
      '',
      '  And 7 more problems.',
      '',
      '  Next: put them right in x.',
      '  See every config option: https://example.test/config.md',
      ''
    ]);
    expect(lines).toContain('  20  x:20:1');
    expect(lines.some((line) => line.includes('x:21:1'))).toBe(false);
  });

  test('counts one problem past twenty as one', () => {
    const lines = render(renderProblems('x', wrongLines(21), DOCS), 0).split('\n');

    expect(lines).toContain('  And 1 more problem.');
  });

  test('shows twenty problems with no count', () => {
    const lines = render(renderProblems('x', wrongLines(20), DOCS), 0).split('\n');

    expect(lines.some((line) => line.startsWith('  And '))).toBe(false);
  });

  test('draws the link as a link where the stream shows links, the URL whole', () => {
    const text = render(renderProblems('x', [BRACKET], DOCS), 16, Infinity, true);

    expect(text).toContain(`\u001B]8;;${DOCS.url}`);
    expect(text).toContain(DOCS.url);
  });

  test('ends with the next step, then the link to every option as the last line', () => {
    const lines = renderProblems('x', [BRACKET], DOCS);

    expect(lines.at(-2)?.slice(0, 2)).toEqual(['  ', 'Next: ']);
    expect(lines.at(-1)?.slice(0, 1)).toEqual(['  ']);
    expect(lines.at(-1)?.slice(-2)).toEqual([
      'See every config option: ',
      { link: DOCS.url, href: DOCS.url }
    ]);
  });

  test("says the words of the file's own reader before the link", () => {
    const text = render(
      renderProblems('bfloo/accepted-dangers.yaml', [BRACKET], {
        see: 'See every option:',
        url: 'https://example.test/accepted-dangers.md'
      }),
      0
    );

    expect(text).toContain('  See every option: https://example.test/accepted-dangers.md\n');
    expect(text).not.toContain('config');
  });

  test('wraps the link line at a narrow width with its continuation at the indent of `See`', () => {
    const url = 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/config.md';
    const text = render(renderProblems('x', [BRACKET], { ...DOCS, url }), 0, 40);
    const last = text.trimEnd().split('\n');
    const start = last.findIndex((line) => line.startsWith('  See every'));

    expect(start).toBeGreaterThan(-1);
    expect(last.slice(start + 1).length).toBeGreaterThan(0);
    expect(last.slice(start + 1).every((line) => /^ {2}\S/.test(line))).toBe(true);
  });

  test('writes nothing for no problems', () => {
    expect(renderProblems('bfloo/config.yaml', [], DOCS)).toEqual([]);
  });
});
