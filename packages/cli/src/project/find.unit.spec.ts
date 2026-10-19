// `ConfigSearchError`'s message: where the search stopped, and why, in words

import { describe, expect, test } from 'bun:test';

import { ConfigSearchError } from './find.ts';

describe('ConfigSearchError', () => {
  test.each([
    { code: 'EACCES', reason: 'permission denied' },
    { code: 'EPERM', reason: 'permission denied' },
    { code: 'ELOOP', reason: 'a symbolic link points back at itself' },
    { code: 'EIO', reason: 'EIO' }
  ])('says where the search stopped, and why, for $code', ({ code, reason }) => {
    expect(new ConfigSearchError('/work/app', code).message).toBe(
      `Can't look for bfloo/config.yaml in '/work/app': ${reason}.`
    );
  });
});
