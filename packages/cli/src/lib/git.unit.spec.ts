// `shortCommit`: a full commit hash as its first seven characters, anything else as it is

import { describe, expect, test } from 'bun:test';

import { shortCommit } from './git.ts';

describe('shortCommit', () => {
  test.each([
    ['6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c', '6d062a8'],
    ['6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f708192a3b4c5d6e7f8', '6d062a8']
  ])('shortens the full hash %p to %p', (hash, short) => {
    expect(shortCommit(hash)).toBe(short);
  });

  test.each(['HEAD', 'main~1', 'feat/format', '6d062a8', '6d062a8e43eb', 'a'.repeat(41), ''])(
    'leaves %p as the person wrote it',
    (ref) => {
      expect(shortCommit(ref)).toBe(ref);
    }
  );
});
