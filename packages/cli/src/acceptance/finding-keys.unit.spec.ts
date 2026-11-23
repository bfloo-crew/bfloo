// `dangerKeysOf` and `isDangerCode`: the keys a danger finding is named by in the file, for each
// code, and what is no danger the file can name

import { describe, expect, test } from 'bun:test';

import { at, found, foundEnum, foundIndex } from '../review/review.fixtures.ts';
import { DANGER_KEYS } from './constants.ts';
import { dangerKeysOf, isDangerCode } from './finding-keys.ts';
import { DANGER_VALUES, DANGERS } from './match.fixtures.ts';
import type { DangerCode } from './types.ts';

// The seven codes a file can accept
const CODES = Object.keys(DANGER_KEYS).filter((code): code is DangerCode => code in DANGER_KEYS);

describe('dangerKeysOf', () => {
  test.each(CODES.map((code) => ({ code })))(
    'gives the keys of a $code finding, the code’s own and no other',
    ({ code }) => {
      expect(dangerKeysOf(DANGERS[code])).toEqual({ code, keys: DANGER_VALUES[code] });
    }
  );

  test('gives the keys in the order of the table of keys', () => {
    expect(Object.keys(dangerKeysOf(DANGERS['type-changed'])?.keys ?? {})).toEqual([
      'schema',
      'table',
      'column',
      'from',
      'to'
    ]);
  });

  test('names a table by its namespace and name as the finding gives them', () => {
    const finding = found('column-dropped', 'danger', 'c', {}, at('t', 's'));

    expect(dangerKeysOf(finding)?.keys).toEqual({ schema: 's', table: 't', column: 'c' });
  });

  test('names an enum type by its own namespace and name', () => {
    const finding = foundEnum(
      'enum-label-removed',
      'danger',
      { label: 'L' },
      {
        namespace: 's',
        name: 'e'
      }
    );

    expect(dangerKeysOf(finding)?.keys).toEqual({ schema: 's', enum: 'e', label: 'L' });
  });

  test('gives nothing for a type change that is only a warning', () => {
    const finding = found('type-changed', 'warning', 'id', { before: 'integer', after: 'bigint' });

    expect(dangerKeysOf(finding)).toBeUndefined();
  });

  test('gives nothing for a code that is no danger the file can name', () => {
    expect(dangerKeysOf(found('column-renamed', 'warning', 'c'))).toBeUndefined();
    expect(dangerKeysOf(foundIndex('index-added', 'note'))).toBeUndefined();
  });

  test('gives nothing for a finding that lacks a fact its code’s key needs', () => {
    expect(
      dangerKeysOf(found('type-changed', 'danger', 'id', { before: 'integer' }))
    ).toBeUndefined();
    expect(dangerKeysOf(foundEnum('enum-label-removed', 'danger', {}))).toBeUndefined();
    expect(dangerKeysOf(found('column-dropped', 'danger', null))).toBeUndefined();
  });

  test('gives nothing for a fact that is not text', () => {
    const finding = found('type-changed', 'danger', 'id', { before: 4, after: 'bigint' });

    expect(dangerKeysOf(finding)).toBeUndefined();
  });
});

describe('isDangerCode', () => {
  test.each(CODES.map((code) => ({ code })))('is true for $code', ({ code }) => {
    expect(isDangerCode(code)).toBe(true);
  });

  test.each(['column-renamed', 'index-added', 'toString', '__proto__', ''])(
    'is false for %p',
    (code) => {
      expect(isDangerCode(code)).toBe(false);
    }
  );
});
