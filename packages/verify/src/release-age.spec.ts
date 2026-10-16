// Packages
import { describe, expect, test } from 'bun:test';

// Project
import { addedPackages, splitId, tooNew } from './release-age.ts';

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
    ['ms@2.1.3', { name: 'ms', version: '2.1.3' }],
    ['@types/bun@1.4.2', { name: '@types/bun', version: '1.4.2' }],
    ['a@1.0.0-beta.1', { name: 'a', version: '1.0.0-beta.1' }]
  ])('%s', (id, expected) => {
    expect(splitId(id)).toEqual(expected);
  });
});

describe('tooNew', () => {
  const day = 86_400;
  const now = Date.parse('2026-10-16T12:00:00Z');

  test.each([
    ['eight days old', '2026-10-08T12:00:00Z', false],
    ['exactly seven days old', '2026-10-09T12:00:00Z', false],
    ['a second short of seven days', '2026-10-09T12:00:01Z', true],
    ['published today', '2026-10-16T08:00:00Z', true],
    ['with no date', undefined, true],
    ['with a date that is no date', 'yesterday-ish', true]
  ])('a version %s', (_name, published, expected) => {
    expect(tooNew(published, now, 7 * day)).toBe(expected);
  });
});
