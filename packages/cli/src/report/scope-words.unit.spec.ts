// `checkedWords`, `notCheckedWords`, `replayedWords`, `submodulesWords`, `configProblemsWords` and
// `gateMajorNoteWords`: the sentences that say what a report checked and what it did not, told
// from the snapshot's two lists, which PostgreSQL it ran on and where its major came from, that
// git submodules are not checked out, that a config with problems was not read, and that a gate
// did not follow the config's key

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, plain, say } from '@bfloo/words';

import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import {
  checkedWords,
  configProblemsWords,
  gateMajorNoteWords,
  notCheckedWords,
  replayedWords,
  submodulesWords
} from './scope-words.ts';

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

describe('replayedWords with a source', () => {
  test('says where the major came from, in the words given, before the stop', () => {
    expect(plain(replayedWords('17.4', say`(${asCommand('--postgres-version')})`))).toBe(
      'Replayed on PostgreSQL 17.4 (--postgres-version).'
    );
    expect(plain(replayedWords('15.8', say`(${asPath('bfloo/config.yaml')})`))).toBe(
      'Replayed on PostgreSQL 15.8 (bfloo/config.yaml).'
    );
  });

  test('keeps the mark of a marked word in the source', () => {
    expect(replayedWords('17.4', say`(${asCommand('--postgres-version')})`)).toContainEqual({
      text: '--postgres-version',
      style: 'command'
    });
  });
});

describe('configProblemsWords', () => {
  test('says the config has problems and was not read, and where to see them, with a stop', () => {
    expect(plain(configProblemsWords())).toBe(
      'bfloo/config.yaml has problems, so it was not read: run bfloo to see them.'
    );
  });

  test('marks the file as a path and the command as a command', () => {
    expect(configProblemsWords()).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
    expect(configProblemsWords()).toContainEqual({ text: 'bfloo', style: 'command' });
  });
});

describe('gateMajorNoteWords', () => {
  test('says what the config says for the database, and that the gate replayed on the target’s', () => {
    expect(
      plain(
        gateMajorNoteWords({
          configured: 17,
          running: 16,
          database: 'main',
          environment: 'production'
        })
      )
    ).toBe(
      'bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on.'
    );
  });

  test('marks the file as a path, and the database and the environment as names', () => {
    const words = gateMajorNoteWords({
      configured: 15,
      running: 18,
      database: 'analytics',
      environment: 'staging'
    });

    expect(words).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
    expect(words).toContainEqual({ text: 'analytics', style: 'name' });
    expect(words).toContainEqual({ text: 'staging', style: 'name' });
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
