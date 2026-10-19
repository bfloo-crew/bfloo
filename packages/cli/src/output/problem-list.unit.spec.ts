// `renderProblems`: a file's problems laid out with their places, messages and fixes, and those
// past the limit counted

import { describe, expect, test } from 'bun:test';

import type { Problem } from '../lib/problems.ts';
import { renderProblems } from './problem-list.ts';
import { render } from './terminal.ts';

// A problem with a key path and a fix
const PASSWORD: Problem = {
  line: 12,
  column: 9,
  path: 'environments.production.connections.main.password',
  message: "A password can't be written in this file: read it from a variable.",
  fix: ['password: { env: DB_PASSWORD }']
};

// A problem in the text itself, with neither
const BRACKET: Problem = { line: 3, column: 1, message: 'A list is never closed.' };

// Problems on lines 1 to `count`, each saying only that it is wrong
function wrongLines(count: number): Problem[] {
  return Array.from({ length: count }, (_, index) => ({
    line: index + 1,
    column: 1,
    message: 'Wrong.'
  }));
}

describe('renderProblems', () => {
  test('writes each problem at its place, its message under it, its fix under that', () => {
    const text = render(renderProblems('bfloo/config.yaml', [BRACKET, PASSWORD]), false);

    expect(text).toBe(
      [
        'bfloo/config.yaml:3:1',
        '  A list is never closed.',
        '',
        'bfloo/config.yaml:12:9  environments.production.connections.main.password',
        "  A password can't be written in this file: read it from a variable.",
        '    password: { env: DB_PASSWORD }',
        ''
      ].join('\n')
    );
  });

  test('shows the place in bold', () => {
    const text = render(renderProblems('bfloo/config.yaml', [BRACKET]), true);

    expect(text).toBe('\x1b[1mbfloo/config.yaml:3:1\x1b[22m\n  A list is never closed.\n');
  });

  test('shows twenty problems, and counts the rest', () => {
    const lines = render(renderProblems('x', wrongLines(22)), false).split('\n');

    expect(lines.slice(-6)).toEqual(['', 'x:20:1', '  Wrong.', '', 'And 2 more problems.', '']);
  });

  test('counts one problem past twenty as one', () => {
    const lines = render(renderProblems('x', wrongLines(21)), false).split('\n');

    expect(lines.slice(-3)).toEqual(['', 'And 1 more problem.', '']);
  });

  test('shows twenty problems with no count', () => {
    const lines = render(renderProblems('x', wrongLines(20)), false).split('\n');

    expect(lines.slice(-3)).toEqual(['x:20:1', '  Wrong.', '']);
  });

  test('writes nothing for no problems', () => {
    expect(renderProblems('bfloo/config.yaml', [])).toEqual([]);
  });
});
