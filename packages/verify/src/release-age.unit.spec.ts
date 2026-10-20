// The release-age rule: the versions a lockfile adds, a package's name and version, and whether a
// version is too young to use

import { describe, expect, test } from 'bun:test';

import { addedPackages, splitId, tooNew } from './release-age.ts';

// A lockfile of registry packages, as bun.lock writes them, holding the versions given
const lock = (...ids: string[]) => ({
  lockfileVersion: 2,
  workspaces: { '': { name: 'root' } },
  packages: Object.fromEntries(ids.map((id, index) => [`p${index}`, [id, '', {}, 'sha512-x']]))
});

describe('addedPackages', () => {
  test('lists the versions the head adds, in its order', () => {
    expect(
      addedPackages(lock('a@1.0.0', 'b@1.0.0'), lock('c@1.0.0', 'a@1.0.0', 'b@2.0.0'))
    ).toEqual(['c@1.0.0', 'b@2.0.0']);
  });

  test('counts every package as added when the base had no lockfile', () => {
    expect(addedPackages(null, lock('a@1.0.0'))).toEqual(['a@1.0.0']);
  });

  test('ignores workspace links and lists a version nested twice once', () => {
    const head = {
      ...lock(),
      packages: {
        '@x/cli': ['@x/cli@workspace:packages/cli'],
        a: ['a@1.0.0', '', {}, 'sha512-x'],
        'b/a': ['a@1.0.0', '', {}, 'sha512-x']
      }
    };

    expect(addedPackages(null, head)).toEqual(['a@1.0.0']);
  });
});

describe('splitId', () => {
  test.each([
    { id: 'ms@2.1.3', name: 'ms', version: '2.1.3' },
    { id: '@types/bun@1.4.2', name: '@types/bun', version: '1.4.2' },
    { id: 'a@1.0.0-beta.1', name: 'a', version: '1.0.0-beta.1' }
  ])('splits $id into its name and its version', ({ id, name, version }) => {
    expect(splitId(id)).toEqual({ name, version });
  });
});

describe('tooNew', () => {
  // A day, in seconds, as the minimum age is given
  const DAY = 86_400;

  // The moment every case is judged at
  const NOW = Date.parse('2026-10-16T12:00:00Z');

  test.each([
    { age: 'eight days old', published: '2026-10-08T12:00:00Z' },
    { age: 'exactly seven days old', published: '2026-10-09T12:00:00Z' }
  ])('lets in a version $age', ({ published }) => {
    expect(tooNew(published, NOW, 7 * DAY)).toBe(false);
  });

  test.each([
    { age: 'a second short of seven days', published: '2026-10-09T12:00:01Z' },
    { age: 'published today', published: '2026-10-16T08:00:00Z' }
  ])('holds back a version $age', ({ published }) => {
    expect(tooNew(published, NOW, 7 * DAY)).toBe(true);
  });

  test('holds back a version with no date', () => {
    expect(tooNew(undefined, NOW, 7 * DAY)).toBe(true);
  });

  test('holds back a version whose date is not a date', () => {
    expect(tooNew('yesterday-ish', NOW, 7 * DAY)).toBe(true);
  });
});
