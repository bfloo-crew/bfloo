// `databaseNamedAfter`: the database name a project's folder gives, each example of the rule, its
// edge cases, and that every name it makes is one the config takes

import { describe, expect, test } from 'bun:test';

import { nameProblem } from '../../config/schema/mappings.ts';
import { FALLBACK_DATABASE } from './constants.ts';
import { databaseNamedAfter } from './database-name.ts';

// Each folder's name and the database name it gives, the examples of the rule and its edges
const EXAMPLES: { case: string; folder: string; name: string }[] = [
  { case: 'a name already valid', folder: 'shop', name: 'shop' },
  { case: 'a valid name with digits, `_` and `-`', folder: 'shop_2-eu', name: 'shop_2-eu' },
  { case: 'upper case', folder: 'SHOP', name: 'shop' },
  { case: 'a space', folder: 'My Shop', name: 'my-shop' },
  { case: 'a dot', folder: 'web.client', name: 'web-client' },
  { case: 'a run of other characters, as one `-`', folder: 'a. .b', name: 'a-b' },
  { case: 'digits before the first letter', folder: '2024-api', name: 'api' },
  { case: 'a `_` and a `-` before the first letter', folder: '_-shop', name: 'shop' },
  { case: 'a trailing `-` from another character', folder: 'shop!', name: 'shop' },
  { case: 'a trailing `-` written', folder: 'shop--', name: 'shop' },
  { case: 'a trailing `_`, which a name may end with', folder: 'shop_', name: 'shop_' },
  { case: 'letters other than a-z', folder: 'café', name: 'caf' },
  { case: 'a letter with an accent in the middle', folder: 'Ünïcode', name: 'n-code' },
  { case: 'a leading run of `-` and a trailing `_`', folder: '--weird__', name: 'weird__' },
  { case: 'an accented first letter', folder: 'Éclair', name: 'clair' },
  { case: 'accented letters only', folder: 'ÀÉÎ', name: FALLBACK_DATABASE },
  { case: 'a leading and a trailing `__`', folder: '__main__', name: 'main__' },
  { case: 'a digit before the first letter', folder: '9lives', name: 'lives' },
  { case: 'spaces between letters', folder: 'a b c', name: 'a-b-c' },
  { case: 'a `-` only', folder: '-', name: FALLBACK_DATABASE },
  { case: 'a `-` on each side', folder: '--x--', name: 'x' },
  {
    case: 'a capital with a dot, lower-cased in two characters',
    folder: 'İstanbul',
    name: 'i-stanbul'
  },
  { case: 'digits only', folder: '123', name: FALLBACK_DATABASE },
  { case: 'underscores only', folder: '___', name: FALLBACK_DATABASE },
  { case: 'no letter at all', folder: '2024-01', name: FALLBACK_DATABASE },
  { case: 'a dot only', folder: '.', name: FALLBACK_DATABASE },
  { case: 'dots only', folder: '...', name: FALLBACK_DATABASE },
  { case: 'a name of characters no name takes', folder: '日本語', name: FALLBACK_DATABASE },
  { case: 'an empty name', folder: '', name: FALLBACK_DATABASE },
  { case: 'a long name, kept whole', folder: `a${'b'.repeat(120)}`, name: `a${'b'.repeat(120)}` }
];

describe('databaseNamedAfter', () => {
  test('falls back to app when nothing is left', () => {
    expect(FALLBACK_DATABASE).toBe('app');
  });

  test.each(EXAMPLES)('gives $name for $case', ({ folder, name }) => {
    expect(databaseNamedAfter(folder)).toBe(name);
  });

  test.each([
    { case: 'a project folder', path: '/home/me/code/My Shop', name: 'my-shop' },
    { case: 'a folder with a trailing slash', path: '/home/me/code/shop/', name: 'shop' },
    { case: 'a relative path', path: 'apps/web.client', name: 'web-client' },
    { case: 'the root of the disk, which has no name', path: '/', name: FALLBACK_DATABASE }
  ])('reads only the last part of a path: $case', ({ path, name }) => {
    expect(databaseNamedAfter(path)).toBe(name);
  });

  test.each(EXAMPLES.map(({ folder }) => folder))(
    "makes a name the config takes from '%s'",
    (folder) => {
      expect(nameProblem(databaseNamedAfter(folder))).toBeUndefined();
    }
  );
});
