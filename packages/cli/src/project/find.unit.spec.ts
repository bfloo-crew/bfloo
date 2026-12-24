// `ConfigSearchError`'s message: where the search stopped, and why, in words; and the paths a
// person is shown, from the folder bfloo runs in

import { describe, expect, test } from 'bun:test';

import { configOf, ConfigSearchError, shownPath } from './find.ts';

describe('shownPath', () => {
  test.each([
    { case: 'the folder itself', path: '/work/shop', shown: '.' },
    {
      case: 'a file below',
      path: '/work/shop/apps/api/bfloo/config.yaml',
      shown: 'apps/api/bfloo/config.yaml'
    },
    { case: 'a file above', path: '/work/bfloo/config.yaml', shown: '../bfloo/config.yaml' }
  ])('shows $case from the folder bfloo runs in', ({ path, shown }) => {
    expect(shownPath('/work/shop', path)).toBe(shown);
  });
});

describe('configOf', () => {
  test("gives the config's path in a project's folder", () => {
    expect(configOf('/work/shop')).toBe('/work/shop/bfloo/config.yaml');
  });
});

describe('ConfigSearchError', () => {
  test.each([
    { code: 'EACCES', reason: 'permission denied' },
    { code: 'EPERM', reason: 'permission denied' },
    { code: 'ELOOP', reason: 'a symbolic link points back at itself' },
    { code: 'EIO', reason: 'EIO' }
  ])('says where the search stopped, and why, for $code', ({ code, reason }) => {
    expect(new ConfigSearchError('/work/app', code).message).toBe(
      `Couldn't look for bfloo/config.yaml in /work/app: ${reason}`
    );
  });

  test("says whose config it is, and what to do, when it isn't the user's", () => {
    const error = ConfigSearchError.notYours('/work', 1001);

    expect(error.message).toBe(
      "Couldn't look for bfloo/config.yaml in /work: it belongs to another user (id 1001), and a config above the folder bfloo runs in is used only when it is yours or root's; run bfloo in the project's own folder, or ask that user to remove it"
    );
  });

  test('holds the folder and the reason apart, for a message that shows the folder its own way', () => {
    const error = new ConfigSearchError('/work/app', 'EACCES');

    expect([error.folder, error.reason]).toEqual(['/work/app', 'permission denied']);
  });
});
