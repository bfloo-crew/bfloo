// `checkedWords`, `notCheckedWords`, `replayedWords` and `submodulesWords`: the sentences that say
// what a report checked and what it did not, told from the snapshot's two lists, which PostgreSQL
// it ran on, and that git submodules are not checked out

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import { checkedWords, notCheckedWords, replayedWords, submodulesWords } from './scope-words.ts';

describe('checkedWords', () => {
  test('lists what a snapshot reads, as a sentence lists things', () => {
    expect(plain(checkedWords())).toBe(
      'Checked: tables, columns, constraints, indexes and enum types.'
    );
  });

  test('says every word of the snapshot’s list, in its order', () => {
    const text = plain(checkedWords());
    const positions = SNAPSHOT_CHECKED.map((item) => text.indexOf(item.word));

    expect(positions.every((position) => position > 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('replayedWords', () => {
  test('says the version in full, as the server named it, ended with a stop', () => {
    expect(plain(replayedWords('16.11'))).toBe('Replayed on PostgreSQL 16.11.');
    expect(plain(replayedWords('16.4'))).toBe('Replayed on PostgreSQL 16.4.');
  });
});

describe('submodulesWords', () => {
  test('says the replay does not check submodules out, with no mark and no stop', () => {
    expect(plain(submodulesWords())).toBe(
      'this repository has git submodules; the replay does not check them out, so migrations inside one are not run'
    );
  });
});

describe('notCheckedWords', () => {
  test('lists what a snapshot does not read, as a sentence lists things', () => {
    expect(plain(notCheckedWords())).toBe(
      'Not checked: views, functions, triggers, sequences, policies, roles, grants and rows.'
    );
  });

  test('says every word of the snapshot’s list, in its order', () => {
    const text = plain(notCheckedWords());
    const positions = SNAPSHOT_NOT_CHECKED.map((item) => text.indexOf(item.word));

    expect(positions.every((position) => position > 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
