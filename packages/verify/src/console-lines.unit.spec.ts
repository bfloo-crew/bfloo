// What of the test script's output is kept for a package with no results to read: its own lines,
// but for its passing tests', Bun's list of failed tests and the runner's own lines

import { describe, expect, test } from 'bun:test';

import { consoleLines } from './console-lines.ts';

// The packages the lines are told by
const PACKAGES = ['@bfloo/words', '@bfloo/cli'];

// Lines as `bun run --workspaces` prints a package's
const prefixed = (name: string, lines: readonly string[]) =>
  lines.map((line) => `${name} test: ${line}`);

describe('consoleLines', () => {
  test('keeps each package’s lines, without its prefix, but for the lines that say nothing of a failure', () => {
    const output = [
      ...prefixed('@bfloo/words', [
        'Quick lane: 1 spec file, 12 workers',
        'src/a.unit.spec.ts:',
        '(pass) a > fine [0.10ms]',
        '(skip) a > skipped',
        '(todo) a > later',
        '(fail) a > broken [0.10ms]',
        ' 1 fail',
        'Exited with code 1',
        'Log of this failed run: /x/y.log'
      ]),
      ...prefixed('@bfloo/cli', ['(pass) b', 'Exited with code 0'])
    ].join('\n');

    const { byPackage } = consoleLines(output, PACKAGES);

    expect(byPackage.get('@bfloo/words')).toEqual([
      'Quick lane: 1 spec file, 12 workers',
      'src/a.unit.spec.ts:',
      '(fail) a > broken [0.10ms]',
      ' 1 fail'
    ]);
    expect(byPackage.has('@bfloo/cli')).toBe(false);
  });

  test('drops the list Bun ends a long run with, and keeps what follows it', () => {
    const output = prefixed('@bfloo/words', [
      '(fail) a > broken [0.10ms]',
      '',
      '2 tests failed:',
      '(fail) a > broken [0.10ms]',
      '(fail) a > worse [0.10ms]',
      '',
      ' 5 pass',
      ' 2 fail'
    ]).join('\n');

    const { byPackage } = consoleLines(output, PACKAGES);

    expect(byPackage.get('@bfloo/words')).toEqual([
      '(fail) a > broken [0.10ms]',
      '',
      ' 5 pass',
      ' 2 fail'
    ]);
  });

  test('keeps the lines no package wrote, but the echo of the command, in all of them', () => {
    const output = [
      '$ bun run --workspaces --if-present test',
      '@bfloo/words test: boom',
      'error: script "test" exited with code 1'
    ].join('\n');

    const { all, byPackage } = consoleLines(output, PACKAGES);

    expect(all).toEqual(['@bfloo/words test: boom', 'error: script "test" exited with code 1']);
    expect(byPackage.get('@bfloo/words')).toEqual(['boom']);
  });

  test('removes control codes, and leaves no blank line at the start, the end or doubled', () => {
    const esc = String.fromCharCode(27);
    const output = prefixed('@bfloo/words', [
      '',
      `${esc}[31mred${esc}[39m`,
      '',
      '',
      'end',
      ''
    ]).join('\n');

    const { byPackage } = consoleLines(output, PACKAGES);

    expect(byPackage.get('@bfloo/words')).toEqual(['red', '', 'end']);
  });

  test('drops a file header with nothing under it, and keeps the last, which may have crashed', () => {
    const output = prefixed('@bfloo/words', [
      'src/a.unit.spec.ts:',
      '(pass) a',
      'src/b.unit.spec.ts:',
      '(pass) b',
      '',
      'src/c.unit.spec.ts:',
      '(fail) c',
      'src/d.docker.spec.ts:'
    ]).join('\n');

    const { byPackage, all } = consoleLines(output, PACKAGES);

    expect(byPackage.get('@bfloo/words')).toEqual([
      'src/c.unit.spec.ts:',
      '(fail) c',
      'src/d.docker.spec.ts:'
    ]);
    expect(all).toEqual([
      '@bfloo/words test: src/c.unit.spec.ts:',
      '@bfloo/words test: (fail) c',
      '@bfloo/words test: src/d.docker.spec.ts:'
    ]);
  });

  test('tells a package by the longest name that begins its line', () => {
    const output = '@bfloo/cli-tools test: x\n@bfloo/cli test: y';

    const { byPackage } = consoleLines(output, ['@bfloo/cli', '@bfloo/cli-tools']);

    expect(byPackage.get('@bfloo/cli-tools')).toEqual(['x']);
    expect(byPackage.get('@bfloo/cli')).toEqual(['y']);
  });
});
