// `shortCommit`: a full commit hash as its first seven characters, anything else as it is;
// `commitWords`: a commit as a report names it

import { describe, expect, test } from 'bun:test';

import { commitWords, shortCommit } from './git.ts';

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

describe('commitWords', () => {
  const full = '35e3b30e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c';

  test('says the name and the short hash for a name that is a ref', () => {
    expect(commitWords('main', full)).toBe('main 35e3b30');
  });

  test.each(['35e3b30', full])('says the short hash alone when the name is %p', (name) => {
    expect(commitWords(name, full)).toBe('35e3b30');
  });
});
