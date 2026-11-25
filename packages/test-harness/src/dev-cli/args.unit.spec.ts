// bfloo-dev's words: its own words only as the first argument, `--at` and its target, the options
// of install and uninstall, and a target's shape, a folder or a ref

import { describe, expect, test } from 'bun:test';

import { parseCall, parseFolderOption, shapeOf } from './args.ts';

describe('parseCall', () => {
  test('gives every argument to bfloo, whatever its shape', () => {
    expect(parseCall(['review', '--base', 'main', '--json'])).toEqual({
      call: 'run',
      args: ['review', '--base', 'main', '--json']
    });
  });

  test('runs bfloo with no arguments for a bare call', () => {
    expect(parseCall([])).toEqual({ call: 'run', args: [] });
  });

  test('leaves bfloo --help to bfloo', () => {
    expect(parseCall(['--help'])).toEqual({ call: 'run', args: ['--help'] });
  });

  test('keeps an empty argument, an argument with spaces and a leading dash as they are', () => {
    expect(parseCall(['env', '', 'a b', '--', '-x'])).toEqual({
      call: 'run',
      args: ['env', '', 'a b', '--', '-x']
    });
  });

  describe('--at', () => {
    test('takes the target after it and gives the rest to bfloo', () => {
      expect(parseCall(['--at', 'main', '--version'])).toEqual({
        call: 'run',
        at: 'main',
        args: ['--version']
      });
    });

    test('takes a folder target the same way', () => {
      expect(parseCall(['--at', '../other', 'ping'])).toEqual({
        call: 'run',
        at: '../other',
        args: ['ping']
      });
    });

    test('runs bfloo with no arguments when only the target follows', () => {
      expect(parseCall(['--at', 'main'])).toEqual({ call: 'run', at: 'main', args: [] });
    });

    test('refuses a call with no target', () => {
      expect(parseCall(['--at'])).toEqual({
        problem: '--at takes a branch, a commit or a folder.'
      });
    });

    test('refuses an empty target', () => {
      expect(parseCall(['--at', '', 'ping'])).toEqual({
        problem: '--at takes a branch, a commit or a folder.'
      });
    });

    test('gives bfloo an own word that comes after the target', () => {
      expect(parseCall(['--at', 'main', 'which'])).toEqual({
        call: 'run',
        at: 'main',
        args: ['which']
      });
    });

    test('leaves --at to bfloo when it is not the first argument', () => {
      expect(parseCall(['review', '--at', 'main'])).toEqual({
        call: 'run',
        args: ['review', '--at', 'main']
      });
    });
  });

  describe('its own words', () => {
    test('reads use with a target', () => {
      expect(parseCall(['use', 'feat/x'])).toEqual({ call: 'use', target: 'feat/x' });
    });

    test('reads use alone as a return to the default', () => {
      expect(parseCall(['use'])).toEqual({ call: 'use' });
    });

    test('refuses use with two targets', () => {
      expect(parseCall(['use', 'a', 'b'])).toEqual({
        problem: 'use takes one branch or folder, not 2.'
      });
    });

    test.each([
      { word: 'which', call: 'which' },
      { word: 'clean', call: 'clean' },
      { word: '--dev-help', call: 'help' }
    ] as const)('reads $word alone', ({ word, call }) => {
      expect(parseCall([word])).toEqual({ call });
    });

    test.each([{ word: 'which' }, { word: 'clean' }, { word: '--dev-help' }])(
      'refuses $word with an argument',
      ({ word }) => {
        expect(parseCall([word, 'x'])).toEqual({
          problem: `${word} takes no arguments, and got 1.`
        });
      }
    );

    test('gives bfloo an own word that is not the first argument', () => {
      expect(parseCall(['review', 'use', 'x'])).toEqual({
        call: 'run',
        args: ['review', 'use', 'x']
      });
    });
  });
});

describe('parseFolderOption', () => {
  test('reads no options', () => {
    expect(parseFolderOption([])).toEqual({});
  });

  test('reads --dir and its folder', () => {
    expect(parseFolderOption(['--dir', './bin'])).toEqual({ dir: './bin' });
  });

  test.each([
    { what: 'a folder with no option', args: ['./bin'] },
    { what: '--dir with no folder', args: ['--dir'] },
    { what: '--dir with an empty folder', args: ['--dir', ''] },
    { what: '--dir with two folders', args: ['--dir', 'a', 'b'] }
  ])('refuses $what', ({ args }) => {
    expect(parseFolderOption(args)).toEqual({
      problem: 'Usage: bfloo-dev install or uninstall, then --dir <folder> if you like.'
    });
  });
});

describe('shapeOf', () => {
  test.each([
    { target: '/abs/path' },
    { target: './notes' },
    { target: '../notes' },
    { target: '~/work/bfloo' },
    { target: '.' }
  ])('takes $target for a folder', ({ target }) => {
    expect(shapeOf(target)).toBe('folder');
  });

  test.each([
    { target: 'main' },
    { target: 'feat/gate-deployed-and-environment' },
    { target: 'v1.2.0' },
    { target: '4d57499' },
    { target: 'origin/main' },
    { target: 'HEAD~2' },
    { target: '..' },
    { target: '.hidden' },
    { target: '~' }
  ])('takes $target for a ref', ({ target }) => {
    expect(shapeOf(target)).toBe('ref');
  });
});
