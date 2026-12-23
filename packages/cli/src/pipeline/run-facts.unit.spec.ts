// `majorFromOf` and `runOf`: where the major came from for each cause a run has, the image and
// whether the database was started or given, from what the replay gave (as of 2026-11-30); the
// submodules that moved and the migration files that changed are read in a real repository
// (`run-facts.integration.spec.ts`)

import { describe, expect, test } from 'bun:test';

import { gitEnvironment, tempFolder } from '@bfloo/test-harness';

import type { RecordImage } from '../review/types.ts';
import { majorFromOf, runOf } from './run-facts.ts';
import type { ReplayExpectation } from './types.ts';

// An image a run started, as the replay gives it
const STARTED: RecordImage = {
  name: 'postgres:16',
  digest: `sha256:${'a'.repeat(64)}`,
  from: 'pinned'
};

// The facts of a run whose commits are in no repository, so no submodule or changed file is read
function runWith(
  expected: ReplayExpectation,
  image: RecordImage | null,
  baseTakenAsEmpty: boolean = false
) {
  return runOf({
    expected,
    replayed: { image, baseTakenAsEmpty },
    root: tempFolder(),
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    shell: gitEnvironment()
  });
}

describe('majorFromOf', () => {
  test('says `option` for the major `--engine-version` gave', () => {
    expect(majorFromOf({ major: 17, because: { found: 'option' } })).toBe('option');
  });

  test('says `config` for the major the config’s `version` gave', () => {
    const expected: ReplayExpectation = {
      major: 17,
      because: { found: 'config', databases: ['main'] }
    };

    expect(majorFromOf(expected)).toBe('config');
  });

  test('says `default` when nothing named a major', () => {
    expect(majorFromOf({ major: 16, because: { found: 'default' } })).toBe('default');
  });

  test('says `database` for a database given, whose own major the replay follows', () => {
    expect(majorFromOf({ follows: 'given' })).toBe('database');
  });

  test('says `database` for a given database named as the cause', () => {
    expect(majorFromOf({ major: 16, because: { found: 'given' } })).toBe('database');
  });

  test('says `database` for a gate’s target named as the cause', () => {
    expect(
      majorFromOf({
        major: 16,
        because: { found: 'database', environment: 'production', encoding: 'UTF8' }
      })
    ).toBe('database');
  });
});

describe('runOf', () => {
  test('says a database bfloo started, with the image the replay gave', () => {
    const run = runWith({ major: 16, because: { found: 'default' } }, STARTED);

    expect(run).toEqual({
      majorFrom: 'default',
      image: STARTED,
      database: 'started',
      submodulesMoved: [],
      migrationFilesChanged: true,
      migrationsRemoved: [],
      migrationsEdited: [],
      baseTakenAsEmpty: false
    });
  });

  test('says whether the replay took the base as an empty database, as the replay said (as of 2026-12-23)', () => {
    const expected: ReplayExpectation = { major: 16, because: { found: 'default' } };

    expect(runWith(expected, STARTED, true).baseTakenAsEmpty).toBe(true);
    expect(runWith(expected, STARTED, false).baseTakenAsEmpty).toBe(false);
  });

  test('keeps the source of the image: the pinned one, the config’s and the option’s', () => {
    const sources: RecordImage['from'][] = ['pinned', 'config', 'option'];
    const from = (source: RecordImage['from']) =>
      runWith({ major: 16, because: { found: 'default' } }, { ...STARTED, from: source }).image
        ?.from;

    expect(sources.map(from)).toEqual(sources);
  });

  test('keeps a digest Docker did not give as null, the database still started', () => {
    const run = runWith(
      { major: 17, because: { found: 'option' } },
      { name: 'postgres:17', digest: null, from: 'option' }
    );

    expect(run).toMatchObject({
      majorFrom: 'option',
      image: { name: 'postgres:17', digest: null, from: 'option' },
      database: 'started'
    });
  });

  test('says a database given, with no image, whose major is its own', () => {
    const run = runWith({ follows: 'given' }, null);

    expect(run).toEqual({
      majorFrom: 'database',
      image: null,
      database: 'given',
      submodulesMoved: [],
      migrationFilesChanged: true,
      migrationsRemoved: [],
      migrationsEdited: [],
      baseTakenAsEmpty: false
    });
  });

  test('says a given database whose major the config said, the config as the source', () => {
    const run = runWith({ major: 17, because: { found: 'config', databases: ['main'] } }, null);

    expect(run).toMatchObject({ majorFrom: 'config', image: null, database: 'given' });
  });

  test('says no submodule moved when git cannot read the commits', () => {
    expect(runWith({ major: 16, because: { found: 'default' } }, null).submodulesMoved).toEqual([]);
  });

  test('says a migration file changed when git cannot read the commits', () => {
    const run = runWith({ major: 16, because: { found: 'default' } }, null);

    expect(run.migrationFilesChanged).toBe(true);
  });
});
