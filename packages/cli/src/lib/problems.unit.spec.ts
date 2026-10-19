// `keyPath`: a key path written as a person reads it, each name that isn't a plain word quoted

import { describe, expect, test } from 'bun:test';

import { keyPath } from './problems.ts';

describe('keyPath', () => {
  test.each([
    { path: ['environments', 'local', 'env_files'], written: 'environments.local.env_files' },
    { path: ['env_files', 0], written: 'env_files[0]' },
    { path: [0, 'name'], written: '[0].name' },
    { path: ['databases', 'read-replica'], written: 'databases.read-replica' },
    { path: ['databases', 'my db'], written: 'databases["my db"]' },
    { path: ['databases', '2nd'], written: 'databases["2nd"]' },
    { path: ['databases', ''], written: 'databases[""]' },
    { path: ['say "hi"'], written: '["say \\"hi\\""]' },
    { path: ['a.b', 'c'], written: '["a.b"].c' },
    { path: ['bell\u0007'], written: '["bell\\u0007"]' },
    { path: [], written: '' }
  ])('writes $path as $written', ({ path, written }) => {
    expect(keyPath(path)).toBe(written);
  });
});
