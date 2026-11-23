// `placeOf`: an end of the direction line, a name and the short hash of its commit, the hash shown
// once when the name is that hash, typed short or in full, and the name alone when it has no commit

import { describe, expect, test } from 'bun:test';

import { placeOf } from './place.ts';

// A commit's full hash, whose short form is `35e3b30`
const COMMIT = '35e3b30aabbccddeeff001122334455667788990';

describe('placeOf', () => {
  test('gives a branch’s name and the short hash of its commit', () => {
    expect(placeOf('main', COMMIT)).toEqual({ name: 'main', commit: '35e3b30' });
  });

  test('gives a tag, or a ref with a tilde, as the name with the short hash', () => {
    expect(placeOf('v1.4.0', COMMIT)).toEqual({ name: 'v1.4.0', commit: '35e3b30' });
    expect(placeOf('main~1', COMMIT)).toEqual({ name: 'main~1', commit: '35e3b30' });
  });

  test('gives the short hash alone for a name that is the short hash', () => {
    expect(placeOf('35e3b30', COMMIT)).toEqual({ name: '35e3b30' });
  });

  test('gives the short hash alone for a name that is the full hash', () => {
    expect(placeOf(COMMIT, COMMIT)).toEqual({ name: '35e3b30' });
  });

  test.each(['35e3', '35e3b30aa', '35e3b30aabb', COMMIT.toUpperCase()])(
    'gives the short hash alone for a name that is the hash typed as %p',
    (name) => {
      expect(placeOf(name, COMMIT)).toEqual({ name: '35e3b30' });
    }
  );

  test('gives both for a name that is hexadecimal text but no start of the hash', () => {
    expect(placeOf('dead', COMMIT)).toEqual({ name: 'dead', commit: '35e3b30' });
    expect(placeOf('main', COMMIT)).toEqual({ name: 'main', commit: '35e3b30' });
  });

  test('gives both for a hash that is another commit’s', () => {
    expect(placeOf('8db28d1', COMMIT)).toEqual({ name: '8db28d1', commit: '35e3b30' });
  });

  test('gives the name alone when it has no commit, as an environment’s', () => {
    expect(placeOf('production')).toEqual({ name: 'production' });
  });
});
