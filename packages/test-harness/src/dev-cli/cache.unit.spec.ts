// Where bfloo-dev's folders are by the XDG rules and which builds the cache removes: the five last
// used are kept, and the build just made never goes

import { describe, expect, test } from 'bun:test';

import { buildPaths, buildsToRemove, cacheFolder, treeFolder, xdgFolder } from './cache.ts';

// A build last used at a time
const used = (key: string, at: number) => ({ key, used: at });

describe('xdgFolder', () => {
  test('takes the variable when it is an absolute path', () => {
    expect(
      xdgFolder('XDG_CACHE_HOME', ['.cache'], { XDG_CACHE_HOME: '/var/cache' }, '/home/ana')
    ).toBe('/var/cache');
  });

  test('takes the folder under the home folder when the variable is not set', () => {
    expect(xdgFolder('XDG_CACHE_HOME', ['.cache'], {}, '/home/ana')).toBe('/home/ana/.cache');
  });

  test.each([{ given: '' }, { given: 'relative/cache' }])(
    'ignores a variable that is not an absolute path, as the specification says ($given)',
    ({ given }) => {
      expect(xdgFolder('XDG_CACHE_HOME', ['.cache'], { XDG_CACHE_HOME: given }, '/home/ana')).toBe(
        '/home/ana/.cache'
      );
    }
  );

  test('joins every segment of the fallback', () => {
    expect(xdgFolder('XDG_DATA_HOME', ['.local', 'share'], {}, '/home/ana')).toBe(
      '/home/ana/.local/share'
    );
  });
});

describe('cacheFolder', () => {
  test('is bfloo-dev in $XDG_CACHE_HOME', () => {
    expect(cacheFolder({ XDG_CACHE_HOME: '/var/cache' }, '/home/ana')).toBe('/var/cache/bfloo-dev');
  });

  test('is bfloo-dev in ~/.cache without it, on every system', () => {
    expect(cacheFolder({}, '/home/ana')).toBe('/home/ana/.cache/bfloo-dev');
  });
});

describe('buildPaths and treeFolder', () => {
  test('put a build in builds/<key>/bfloo', () => {
    expect(buildPaths('/c', 'abc')).toEqual({
      folder: '/c/builds/abc',
      binary: '/c/builds/abc/bfloo'
    });
  });

  test('put a tree in trees/<id>', () => {
    expect(treeFolder('/c', '42-ab')).toBe('/c/trees/42-ab');
  });
});

describe('buildsToRemove', () => {
  test('removes nothing while there are no more builds than are kept', () => {
    const builds = [used('a', 1), used('b', 2), used('c', 3), used('d', 4), used('e', 5)];

    expect(buildsToRemove(builds, 5)).toEqual([]);
  });

  test('keeps the five most recently used and removes the older ones, the oldest first', () => {
    const builds = [
      used('a', 10),
      used('b', 50),
      used('c', 30),
      used('d', 60),
      used('e', 20),
      used('f', 40),
      used('g', 70)
    ];

    expect(buildsToRemove(builds, 5)).toEqual(['a', 'e']);
  });

  test('keeps the build just made even when it is the oldest', () => {
    const builds = [
      used('new', 1),
      used('b', 2),
      used('c', 3),
      used('d', 4),
      used('e', 5),
      used('f', 6),
      used('g', 7)
    ];

    expect(buildsToRemove(builds, 5, 'new')).toEqual(['b']);
  });

  test('keeps a build just made that is among the newest as it would be', () => {
    const builds = [
      used('a', 1),
      used('b', 2),
      used('c', 3),
      used('d', 4),
      used('e', 5),
      used('f', 6)
    ];

    expect(buildsToRemove(builds, 5, 'f')).toEqual(['a']);
  });

  test('breaks a tie of two used at the same moment by their keys, so the choice is the same every time', () => {
    const builds = [used('b', 1), used('a', 1)];

    expect(buildsToRemove(builds, 1)).toEqual(['b']);
  });

  test('removes every build but the protected one when none is kept', () => {
    expect(buildsToRemove([used('a', 1), used('b', 2)], 0, 'b')).toEqual(['a']);
  });
});
