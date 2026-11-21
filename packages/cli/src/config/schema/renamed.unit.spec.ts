// `valueKind`, `plainScalar` and `renamedKey`: how a key's value is written, which scalars can be
// written back exactly, and the fix that renames an unknown key and keeps its value

import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { plainScalar, renamedKey, valueKind } from './renamed.ts';

describe('valueKind', () => {
  test.each([
    { schema: z.array(z.string()), kind: 'list' },
    { schema: z.array(z.string()).optional(), kind: 'list' },
    { schema: z.string(), kind: 'scalar' },
    { schema: z.number().optional(), kind: 'scalar' },
    { schema: z.boolean(), kind: 'scalar' },
    { schema: z.enum(['a', 'b']), kind: 'scalar' },
    { schema: z.union([z.string(), z.strictObject({ env: z.string() })]), kind: 'scalar' },
    { schema: z.strictObject({ env: z.string() }), kind: 'none' },
    { schema: z.record(z.string(), z.string()), kind: 'none' }
  ])('reads a schema as $kind', ({ schema, kind }) => {
    expect(valueKind(schema)).toBe(kind);
  });
});

describe('plainScalar', () => {
  test.each([
    { value: '.env', written: '.env' },
    { value: 'main.yaml', written: 'main.yaml' },
    { value: 'certs/ca.pem', written: 'certs/ca.pem' },
    { value: 'verify-full', written: 'verify-full' },
    { value: 5432, written: '5432' },
    { value: true, written: 'true' },
    { value: false, written: 'false' }
  ])('writes $value as $written', ({ value, written }) => {
    expect(plainScalar(value)).toBe(written);
  });

  test.each([
    'true',
    'null',
    '.inf',
    '.5',
    '5432',
    '-x',
    'a b',
    'a: b',
    'a #b',
    'user:password@host',
    'host=db',
    '',
    '&anchor'
  ])('writes the text %p as nothing: written plain it would read as something else', (value) => {
    expect(plainScalar(value)).toBe(undefined);
  });

  test.each([
    { value: null },
    { value: undefined },
    { value: [] },
    { value: ['a'] },
    { value: { a: 1 } },
    { value: Number.NaN },
    { value: Number.POSITIVE_INFINITY }
  ])('writes $value as nothing', ({ value }) => {
    expect(plainScalar(value)).toBe(undefined);
  });
});

describe('renamedKey', () => {
  test('writes a scalar under the key it was meant as', () => {
    expect(renamedKey('usr', 'user', 'scalar')({ usr: 'app' })).toEqual(['user: app']);
  });

  test('writes a number and a true or false as they are', () => {
    expect([
      renamedKey('prot', 'port', 'scalar')({ prot: 5432 }),
      renamedKey('allow', 'allow_unverified_tls', 'scalar')({ allow: true })
    ]).toEqual([['port: 5432'], ['allow_unverified_tls: true']]);
  });

  test('writes a text as a one-item list for a key that takes a list', () => {
    expect(renamedKey('env_file', 'env_files', 'list')({ env_file: '.env' })).toEqual([
      'env_files:',
      '  - .env'
    ]);
  });

  test.each([{ value: 5 }, { value: true }, { value: ['.env'] }, { value: 'a b' }])(
    'gives no fix for the list when the value is $value',
    ({ value }) => {
      expect(renamedKey('env_file', 'env_files', 'list')({ env_file: value })).toBe(undefined);
    }
  );

  test('gives no fix for a key whose value is a mapping or a secret', () => {
    expect(renamedKey('passwrd', 'password', 'none')({ passwrd: 'hunter2' })).toBe(undefined);
  });

  test('gives no fix when the input is no mapping, or does not hold the key', () => {
    const fix = renamedKey('usr', 'user', 'scalar');

    expect([fix(undefined), fix('usr'), fix({ other: 'app' })]).toEqual([
      undefined,
      undefined,
      undefined
    ]);
  });
});
