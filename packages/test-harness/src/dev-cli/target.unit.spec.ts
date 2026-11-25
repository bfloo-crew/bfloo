// What a person typed turned into a target, and where the kept target lives by the XDG rules

import { describe, expect, test } from 'bun:test';

import { configFolder, locate } from './target.ts';

describe('locate', () => {
  test('keeps a branch, a tag or a commit as a ref, as typed', () => {
    expect(locate('feat/gate', '/work', '/home/ana')).toEqual({ kind: 'ref', ref: 'feat/gate' });
  });

  test('keeps an absolute path as the folder, and as typed', () => {
    expect(locate('/opt/bfloo', '/work', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/opt/bfloo',
      typed: '/opt/bfloo'
    });
  });

  test('puts a ./ path in the folder the call runs in', () => {
    expect(locate('./notes', '/work', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/work/notes',
      typed: './notes'
    });
  });

  test('puts a ../ path beside the folder the call runs in', () => {
    expect(locate('../other', '/work/here', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/work/other',
      typed: '../other'
    });
  });

  test('takes a dot for the folder the call runs in', () => {
    expect(locate('.', '/work', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/work',
      typed: '.'
    });
  });

  test('puts a ~/ path under the home folder', () => {
    expect(locate('~/bfloo/repos/bfloo-ai-breaks', '/work', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/home/ana/bfloo/repos/bfloo-ai-breaks',
      typed: '~/bfloo/repos/bfloo-ai-breaks'
    });
  });

  test('drops a trailing slash from a folder', () => {
    expect(locate('/opt/bfloo/', '/work', '/home/ana')).toEqual({
      kind: 'folder',
      folder: '/opt/bfloo',
      typed: '/opt/bfloo/'
    });
  });
});

describe('configFolder', () => {
  test('is bfloo-dev in $XDG_CONFIG_HOME', () => {
    expect(configFolder({ XDG_CONFIG_HOME: '/etc/xdg' }, '/home/ana')).toBe('/etc/xdg/bfloo-dev');
  });

  test('is bfloo-dev in ~/.config without it', () => {
    expect(configFolder({}, '/home/ana')).toBe('/home/ana/.config/bfloo-dev');
  });
});
