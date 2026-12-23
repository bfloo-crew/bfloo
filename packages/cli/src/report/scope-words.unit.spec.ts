// `comparedLabel`, `notComparedLabel`, `inNoDatabaseLabel`, `schemaTypoWords`,
// `gateReferencesWords`, `reviewReferencesWords`, `checkedWords`, `checkedKindsWords`,
// `notCheckedWords`, `replayedWords`, `submodulesWords`, `imageNotUsedWords`,
// `gateMajorNoteWords` and `rowsNotReadWords`: the sentences that say what a report checked and
// what it did not, told from the snapshot's two lists, which PostgreSQL it ran on and where its
// major came from, that git submodules are not checked out, that a gate did not follow the
// config's key, and that a gate was told not to read the rows

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, plain, say } from '@bfloo/words';

import { SNAPSHOT_CHECKED, SNAPSHOT_NOT_CHECKED } from '../snapshot/constants.ts';
import { NOT_CHECKED_NAMED } from './constants.ts';
import {
  checkedKindsWords,
  checkedWords,
  comparedLabel,
  gateMajorNoteWords,
  gateReferencesWords,
  imageNotUsedWords,
  inNoDatabaseLabel,
  notCheckedWords,
  notComparedLabel,
  replayedWords,
  reviewReferencesWords,
  rowsNotReadWords,
  schemaTypoWords,
  submodulesWords
} from './scope-words.ts';

describe('gateReferencesWords and reviewReferencesWords', () => {
  test('a gate’s heading counts every reference and ends with a colon', () => {
    expect(plain(gateReferencesWords(4))).toBe(
      'References not checked (4), as their schemas are not compared:'
    );
  });

  test('a review’s heading says what the change adds and what it leaves, both when both are there', () => {
    expect(plain(reviewReferencesWords(2, 18))).toBe(
      'References not checked, as their schemas are not compared: 2 this change adds, 18 more unchanged'
    );
  });

  test('a review’s heading drops a part that is zero, and the word more with the added part', () => {
    expect(plain(reviewReferencesWords(0, 20))).toBe(
      'References not checked, as their schemas are not compared: 20 unchanged'
    );
    expect(plain(reviewReferencesWords(2, 0))).toBe(
      'References not checked, as their schemas are not compared: 2 this change adds'
    );
  });
});

describe('comparedLabel, notComparedLabel and inNoDatabaseLabel', () => {
  test('say the count in parentheses after the label', () => {
    expect(comparedLabel(2)).toBe('compared (2)');
    expect(notComparedLabel(31)).toBe('not compared (31)');
  });

  test('says what is beside a schema no database has', () => {
    expect(inNoDatabaseLabel()).toBe('in no database');
  });
});

describe('schemaTypoWords', () => {
  test('says the schema quoted as a value bfloo could not use, and the config’s path', () => {
    expect(plain(schemaTypoWords('pubic'))).toBe(
      "'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling."
    );
  });

  test('marks the schema as a name and the path as a path, the quotes plain', () => {
    expect(schemaTypoWords('pubic')).toEqual([
      "'",
      asName('pubic'),
      "' is in ",
      asPath('bfloo/config.yaml'),
      ' but in none of the databases: check its spelling.'
    ]);
  });

  test('keeps a mixed-case name and a name with a space as written', () => {
    expect(plain(schemaTypoWords('Billing Data'))).toStartWith("'Billing Data' is in");
  });
});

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
    expect(plain(replayedWords('17.4', say`(${asCommand('--engine-version')})`))).toBe(
      'Replayed on PostgreSQL 17.4 (--engine-version).'
    );
    expect(plain(replayedWords('15.8', say`(${asPath('bfloo/config.yaml')})`))).toBe(
      'Replayed on PostgreSQL 15.8 (bfloo/config.yaml).'
    );
  });

  test('keeps the mark of a marked word in the source', () => {
    expect(replayedWords('17.4', say`(${asCommand('--engine-version')})`)).toContainEqual({
      text: '--engine-version',
      style: 'command'
    });
  });
});

describe('replayedWords with an encoding', () => {
  test('says the encoding of a database that is not UTF8, after the version', () => {
    expect(plain(replayedWords('16.16', undefined, undefined, 'LATIN1'))).toBe(
      'Replayed on PostgreSQL 16.16, in the encoding LATIN1.'
    );
    expect(plain(replayedWords('17.4', undefined, undefined, 'SQL_ASCII'))).toBe(
      'Replayed on PostgreSQL 17.4, in the encoding SQL_ASCII.'
    );
  });

  test('says nothing of UTF8 or of none given, the words as they were', () => {
    expect(plain(replayedWords('16.16', undefined, undefined, 'UTF8'))).toBe(
      'Replayed on PostgreSQL 16.16.'
    );
    expect(plain(replayedWords('16.16'))).toBe('Replayed on PostgreSQL 16.16.');
  });

  test('says it after where the major came from and before the image', () => {
    expect(
      plain(
        replayedWords(
          '17.12',
          say`(${asPath('bfloo/config.yaml')})`,
          'supabase/postgres:17.12.0.002',
          'LATIN1'
        )
      )
    ).toBe(
      'Replayed on PostgreSQL 17.12 (bfloo/config.yaml), in the encoding LATIN1, on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
    );
  });
});

describe('replayedWords with an image', () => {
  test('says the image and where it came from after the version and where it came from', () => {
    expect(
      plain(
        replayedWords(
          '17.12',
          say`(${asPath('bfloo/config.yaml')})`,
          'supabase/postgres:17.12.0.002'
        )
      )
    ).toBe(
      'Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
    );
  });

  test('says the image after a version nothing chose', () => {
    expect(plain(replayedWords('16.11', undefined, 'postgres:16-alpine'))).toBe(
      'Replayed on PostgreSQL 16.11, on the image postgres:16-alpine (bfloo/config.yaml).'
    );
  });

  test('marks the image as a name', () => {
    expect(replayedWords('16.11', undefined, 'postgres:16-alpine')).toContainEqual({
      text: 'postgres:16-alpine',
      style: 'name'
    });
  });
});

describe('imageNotUsedWords', () => {
  test('says the image the config names, the databases, and that the database given was used', () => {
    expect(
      plain(
        imageNotUsedWords({
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        })
      )
    ).toBe(
      'bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used.'
    );
  });

  test('lists several databases as a sentence does', () => {
    expect(
      plain(
        imageNotUsedWords({
          image: 'postgres:17',
          databases: ['main', 'logs'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        })
      )
    ).toContain('for main and logs;');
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

describe('rowsNotReadWords', () => {
  test('says the rows were not read and which option did it, with no mark and no stop', () => {
    expect(plain(rowsNotReadWords())).toBe('Rows not read: --no-rows');
  });

  test('marks the option as a command', () => {
    expect(rowsNotReadWords()).toContainEqual({ text: '--no-rows', style: 'command' });
  });
});

describe('submodulesWords', () => {
  test('says the replay does not check submodules out, with no mark and no stop', () => {
    expect(plain(submodulesWords())).toBe(
      'this repository has git submodules; the replay does not check them out, so migrations inside one are not run'
    );
  });
});

describe('checkedKindsWords', () => {
  test('lists what a snapshot reads with no label and no stop, for the verdict’s sentence', () => {
    expect(plain(checkedKindsWords())).toBe('tables, columns, constraints, indexes and enum types');
  });

  test('is what checkedWords says after its label', () => {
    expect(plain(checkedWords())).toBe(`Checked: ${plain(checkedKindsWords())}.`);
  });
});

describe('notCheckedWords', () => {
  test('names four kinds, counts the others and ends with a colon, for the link after it', () => {
    expect(plain(notCheckedWords())).toBe(
      'Not checked: functions, triggers, views, grants and 25 other kinds:'
    );
  });

  test('counts the others from the snapshot’s list, never by hand', () => {
    const others = SNAPSHOT_NOT_CHECKED.length - NOT_CHECKED_NAMED.length;

    expect(plain(notCheckedWords())).toContain(` and ${others} other kinds:`);
  });

  test('names each kind in the order of the constant', () => {
    const text = plain(notCheckedWords());
    const positions = NOT_CHECKED_NAMED.map((word) => text.indexOf(word));

    expect(positions.every((position) => position > 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('NOT_CHECKED_NAMED', () => {
  test('holds only words of the snapshot’s list of what is not checked', () => {
    const words = SNAPSHOT_NOT_CHECKED.map((item) => item.word);

    expect(NOT_CHECKED_NAMED.filter((word) => !words.includes(word))).toEqual([]);
  });

  test('names four kinds, once each', () => {
    expect(NOT_CHECKED_NAMED).toEqual(['functions', 'triggers', 'views', 'grants']);
    expect(new Set(NOT_CHECKED_NAMED).size).toBe(NOT_CHECKED_NAMED.length);
  });
});
