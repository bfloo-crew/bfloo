import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { keyPath, listed, type Problem, renderProblems } from './problems.ts';

describe('listed', () => {
  test.each([
    { names: ['main'], text: "'main'" },
    { names: ['host', 'user'], text: "'host' and 'user'" },
    { names: ['a', 'b', 'c'], text: "'a', 'b' and 'c'" },
    { names: [], text: '' }
  ])('lists $names as $text', ({ names, text }) => {
    expect(listed(names)).toBe(text);
  });
});

describe('keyPath', () => {
  test.each([
    { path: ['environments', 'local', 'env_files'], written: 'environments.local.env_files' },
    { path: ['env_files', 0], written: 'env_files[0]' },
    { path: [0, 'name'], written: '[0].name' },
    { path: ['databases', 'read-replica'], written: 'databases.read-replica' },
    { path: ['databases', 'my db'], written: 'databases["my db"]' },
    { path: ['databases', '2nd'], written: 'databases["2nd"]' },
    { path: ['databases', ''], written: 'databases[""]' },
    { path: ['say "hi"'], written: '["say \\"hi\\""]' },
    { path: ['a.b', 'c'], written: '["a.b"].c' },
    { path: ['bell\u0007'], written: '["bell\\u0007"]' },
    { path: [], written: '' }
  ])('writes $path as $written', ({ path, written }) => {
    expect(keyPath(path)).toBe(written);
  });
});

const PASSWORD: Problem = {
  line: 12,
  column: 9,
  path: 'environments.production.connections.main.password',
  message: "A password can't be written in this file: read it from a variable.",
  fix: ['password: { env: DB_PASSWORD }']
};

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
