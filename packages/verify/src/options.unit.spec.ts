// How verify reads its command line: the options, the check names in any case and any order, and
// each wrong call, with the line that says what is wrong

import { describe, expect, test } from 'bun:test';

import { parseCall, usage } from './options.ts';

describe('parseCall', () => {
  test('runs every check, plainly, when it is given nothing', () => {
    expect(parseCall([])).toEqual({ kind: 'run', verbose: false, quiet: false, names: [] });
  });

  test.each([
    { args: ['-q'], quiet: true, verbose: false },
    { args: ['--quiet'], quiet: true, verbose: false },
    { args: ['-v'], quiet: false, verbose: true },
    { args: ['--verbose'], quiet: false, verbose: true }
  ])('reads $args as an option', ({ args, quiet, verbose }) => {
    expect(parseCall(args)).toEqual({ kind: 'run', verbose, quiet, names: [] });
  });

  test.each([['-h'], ['--help']])('asks for the usage with %s', (flag) => {
    expect(parseCall([flag])).toMatchObject({ kind: 'help' });
  });

  test('reads check names in the order the checks run, whatever order they came in', () => {
    expect(parseCall(['lint', 'types'])).toMatchObject({ names: ['types', 'lint'] });
  });

  test('reads a name in any case, and `format` as formatting', () => {
    expect(parseCall(['TESTS', 'Format'])).toMatchObject({ names: ['formatting', 'tests'] });
  });

  test('takes a name given twice as one check', () => {
    expect(parseCall(['types', 'types'])).toMatchObject({ names: ['types'] });
  });

  test('combines names with -q, wherever it stands', () => {
    expect(parseCall(['types', '-q', 'lint'])).toEqual({
      kind: 'run',
      verbose: false,
      quiet: true,
      names: ['types', 'lint']
    });
  });

  test('refuses an unknown check, offering the nearest, and lists them all', () => {
    expect(parseCall(['tset'])).toEqual({
      problem:
        'verify has no check tset. Did you mean tests? The checks: bun, lockfile, formatting, types, lint, tests'
    });
  });

  test('refuses an unknown check with no near name, without offering one', () => {
    expect(parseCall(['everything'])).toEqual({
      problem:
        'verify has no check everything. The checks: bun, lockfile, formatting, types, lint, tests'
    });
  });

  test('refuses an option it does not have', () => {
    expect(parseCall(['-x'])).toEqual({
      problem: 'verify has no option -x. The options: -q, -v, -h'
    });
  });

  test('refuses an option written as two letters in one, which it does not read', () => {
    expect(parseCall(['-qv'])).toEqual({
      problem: 'verify has no option -qv. The options: -q, -v, -h'
    });
  });

  test('shows a control character of a wrong argument as a replacement mark, never as itself', () => {
    expect(parseCall(['-\x1b[2J'])).toEqual({
      problem: 'verify has no option -�[2J. The options: -q, -v, -h'
    });
    expect('problem' in parseCall(['zz\x1b]0;x\x07'])).toBe(true);
    expect(JSON.stringify(parseCall(['zz\x1b]0;x\x07']))).not.toContain('\\u001b');
  });

  test('refuses -q and -v together', () => {
    expect(parseCall(['-q', '-v'])).toEqual({
      problem: 'verify can’t be quiet and verbose at once: -q and -v exclude each other'
    });
  });
});

describe('usage', () => {
  test('lists the options, the check names and the exit codes', () => {
    const text = usage();

    expect(text).toContain('-q, --quiet');
    expect(text).toContain('-v, --verbose');
    expect(text).toContain('-h, --help');
    expect(text).toContain('bun, lockfile, formatting, types, lint, tests');
    expect(text).toContain('Exit codes: 0 every check passed, 1 a check failed, 2 a wrong call');
  });
});
