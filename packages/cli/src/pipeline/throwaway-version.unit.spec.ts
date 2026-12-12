// `throwawayVersionProblem`: a throwaway on the major the replay is expected to run on is no
// problem; on another it is a problem that names the major it runs and the one expected with its
// cause (the database a gate checks, the option, the config, or the default), the image when bfloo
// started it or the address when it was given (never its user or password), and the way to change
// that; `becauseWords`, each cause as the words say it; and `followedMajor`, the major of a
// database given taken as the one expected, or refused when bfloo has no image for it

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { plain } from '@bfloo/words';

import { becauseWords, followedMajor, throwawayVersionProblem } from './throwaway-version.ts';
import type { ExpectedMajor, RunProblem } from './types.ts';

// What a server of the given version says of itself: only the version matters to the check
function serverOf(version: string): ServerFacts {
  const [major = '0', minor = '0'] = version.split('.');
  return {
    versionNumber: Number(major) * 10_000 + Number(minor),
    version,
    role: 'postgres',
    database: 'replay',
    superuser: true,
    tls: null,
    encoding: 'UTF8'
  };
}

// The settings of a throwaway somebody gave by address: the host, port and database the message
// shows, and a password it must never show
const GIVEN: Settings = {
  host: '127.0.0.1',
  port: 55_440,
  database: 'replay',
  user: 'owner',
  password: 'hunter2',
  tls: { mode: 'disable', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

// A review's expectation: the default major, 16, nothing said otherwise
const BY_DEFAULT: ExpectedMajor = { major: 16, because: { found: 'default' } };

// A gate's expectation: the database of `production` runs 17
const BY_DATABASE: ExpectedMajor = {
  major: 17,
  because: { found: 'database', environment: 'production', encoding: 'UTF8' }
};

// A review asked for 17 with `--engine-version`
const BY_OPTION: ExpectedMajor = { major: 17, because: { found: 'option' } };

// A review whose config says 17 for two databases, `main` and `analytics`
const BY_CONFIG: ExpectedMajor = {
  major: 17,
  because: { found: 'config', databases: ['main', 'analytics'] }
};

// The problem's fields as label and plain text pairs
function fieldsOf(problem: RunProblem | undefined): string[][] {
  return (problem?.fields ?? []).map(({ label, value }) => [label, plain(value)]);
}

describe('throwawayVersionProblem', () => {
  test('is no problem for a server of the expected major, whatever its minor, from either cause', () => {
    expect(throwawayVersionProblem(serverOf('16.11'), GIVEN, { found: 'given' }, BY_DEFAULT)).toBe(
      undefined
    );
    expect(throwawayVersionProblem(serverOf('16.0'), GIVEN, { found: 'given' }, BY_DEFAULT)).toBe(
      undefined
    );
    expect(throwawayVersionProblem(serverOf('17.4'), GIVEN, { found: 'given' }, BY_DATABASE)).toBe(
      undefined
    );
  });

  test('is a problem for any other major, one that is inside the supported versions too', () => {
    const says = (version: string, expected: ExpectedMajor) =>
      plain(
        throwawayVersionProblem(serverOf(version), GIVEN, { found: 'given' }, expected)?.what ?? []
      );

    expect([
      says('17.4', BY_DEFAULT),
      says('16.2', BY_DATABASE),
      says('14.9', BY_DATABASE)
    ]).toEqual([
      'the throwaway database is PostgreSQL 17, and bfloo replays on PostgreSQL 16 unless told otherwise',
      'the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17',
      'the throwaway database is PostgreSQL 14, and production runs PostgreSQL 17'
    ]);
  });

  test('says the default as the cause for a review: where bfloo replays unless told otherwise', () => {
    const above = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, BY_DEFAULT);
    const below = throwawayVersionProblem(serverOf('15.4'), GIVEN, { found: 'given' }, BY_DEFAULT);

    expect(plain(above?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise'
    );
    expect(plain(below?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 15, and bfloo replays on PostgreSQL 16 unless told otherwise'
    );
  });

  test('says the environment as the cause for a gate, its name marked as a name', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'given' },
      BY_DATABASE
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17'
    );
    expect(problem?.what).toContainEqual({ text: 'production', style: 'name' });
  });

  test('names the image when bfloo started the throwaway, and says to change the option or leave it out', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'started', image: 'postgres:16-alpine', from: 'option' },
      BY_DATABASE
    );

    expect(fieldsOf(problem)).toEqual([['image', 'postgres:16-alpine']]);
    expect(plain(problem?.next ?? [])).toBe(
      'use a PostgreSQL 17 image with --engine-image, or leave the option out and bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: '--engine-image', style: 'command' });
  });

  test('names the address when it was given, never its user or password, and says to change the variable', () => {
    const problem = throwawayVersionProblem(
      serverOf('16.2'),
      GIVEN,
      { found: 'given' },
      BY_DATABASE
    );

    expect(fieldsOf(problem)).toEqual([['address', '127.0.0.1:55440/replay']]);
    expect(JSON.stringify(problem)).not.toContain('hunter2');
    expect(JSON.stringify(problem)).not.toContain('owner');
    expect(plain(problem?.next ?? [])).toBe(
      'give a PostgreSQL 17 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: 'BFLOO_REPLAY_DATABASE_URL', style: 'variable' });
  });

  test('asks for the expected major in the next step, for a review’s default too', () => {
    const started = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18', from: 'pinned' },
      BY_DEFAULT
    );
    const given = throwawayVersionProblem(serverOf('18.1'), GIVEN, { found: 'given' }, BY_DEFAULT);

    expect(plain(started?.next ?? [])).toContain('a PostgreSQL 16 image');
    expect(plain(given?.next ?? [])).toContain('a PostgreSQL 16 database');
  });

  test('offers --engine-version first when an image of a supported major meets the default', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18-alpine', from: 'option' },
      BY_DEFAULT
    );

    expect(plain(problem?.next ?? [])).toBe(
      'say --engine-version 18 to replay on it, use a PostgreSQL 16 image with --engine-image, or leave the option out and bfloo starts one.'
    );
    expect(problem?.next).toContainEqual({ text: '--engine-version 18', style: 'command' });
    expect(problem?.next).toContainEqual({ text: '--engine-image', style: 'command' });
  });

  test.each([15, 17])('offers the major %i the image runs, whichever it is', (major) => {
    const problem = throwawayVersionProblem(
      serverOf(`${major}.2`),
      GIVEN,
      { found: 'started', image: `postgres:${major}`, from: 'option' },
      BY_DEFAULT
    );

    expect(plain(problem?.next ?? [])).toStartWith(
      `say --engine-version ${major} to replay on it, use a PostgreSQL 16 image`
    );
  });

  test('offers no option for an image of a major bfloo does not work with', () => {
    const problem = throwawayVersionProblem(
      serverOf('14.9'),
      GIVEN,
      { found: 'started', image: 'postgres:14', from: 'option' },
      BY_DEFAULT
    );

    expect(plain(problem?.next ?? [])).toBe(
      'use a PostgreSQL 16 image with --engine-image, or leave the option out and bfloo starts one.'
    );
  });

  test.each([
    { name: 'the option', expected: BY_OPTION },
    { name: 'the config', expected: BY_CONFIG },
    { name: 'a gate’s database', expected: BY_DATABASE }
  ])('leaves the next step of an image as it was when $name said the major', ({ expected }) => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18', from: 'option' },
      expected
    );

    expect(plain(problem?.next ?? [])).toBe(
      `use a PostgreSQL ${expected.major} image with --engine-image, or leave the option out and bfloo starts one.`
    );
  });

  test('leaves the next step of a database given as it was, for the default too', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'given' },
      BY_DEFAULT
    );

    expect(plain(problem?.next ?? [])).toBe(
      'give a PostgreSQL 16 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
  });

  test('puts an IPv6 address in brackets, as every message does', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      { ...GIVEN, host: '::1' },
      { found: 'given' },
      BY_DEFAULT
    );

    expect(fieldsOf(problem)).toEqual([['address', '[::1]:55440/replay']]);
  });

  test('says the option as the cause of a review that was asked for a major, with no page to see', () => {
    const problem = throwawayVersionProblem(serverOf('16.2'), GIVEN, { found: 'given' }, BY_OPTION);

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 16, and you asked for PostgreSQL 17'
    );
    expect(problem?.see).toBeUndefined();
  });

  test('says the config as the cause, its file marked as a path and each database as a name, with the page of the key', () => {
    const problem = throwawayVersionProblem(serverOf('16.2'), GIVEN, { found: 'given' }, BY_CONFIG);

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 16, and bfloo/config.yaml says PostgreSQL 17 for main and analytics'
    );
    expect(problem?.what).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
    expect(problem?.what).toContainEqual({ text: 'analytics', style: 'name' });
    expect(problem?.see).toEqual({
      see: 'See every config option:',
      url: 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/config.md'
    });
  });

  test('says a single database of the config by its name alone', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'postgres:18', from: 'option' },
      { major: 17, because: { found: 'config', databases: ['main'] } }
    );

    expect(plain(problem?.what ?? [])).toBe(
      'the throwaway database is PostgreSQL 18, and bfloo/config.yaml says PostgreSQL 17 for main'
    );
    expect(problem?.see?.see).toBe('See every config option:');
  });

  test('tells a config image to be changed in the config, with the page of the key', () => {
    const problem = throwawayVersionProblem(
      serverOf('18.1'),
      GIVEN,
      { found: 'started', image: 'supabase/postgres:18.1.0', from: 'config' },
      BY_OPTION
    );

    expect(fieldsOf(problem)).toEqual([['image', 'supabase/postgres:18.1.0']]);
    expect(plain(problem?.next ?? [])).toBe(
      'change image in bfloo/config.yaml to one of PostgreSQL 17, or give one with --engine-image.'
    );
    expect(problem?.next).toContainEqual({ text: 'image', style: 'key' });
    expect(problem?.see?.see).toBe('See every config option:');
  });

  test('offers --engine-version and the version key first for a config image that meets the default', () => {
    const problem = throwawayVersionProblem(
      serverOf('17.2'),
      GIVEN,
      { found: 'started', image: 'supabase/postgres:17.6.1.002', from: 'config' },
      BY_DEFAULT
    );

    expect(plain(problem?.next ?? [])).toBe(
      'say --engine-version 17 to replay on it, write version: 17 beside image in bfloo/config.yaml, change image in bfloo/config.yaml to one of PostgreSQL 16, or give one with --engine-image.'
    );
    expect(problem?.see?.see).toBe('See every config option:');
  });
});

describe('becauseWords', () => {
  test.each([
    { expected: BY_DEFAULT, says: 'bfloo replays on PostgreSQL 16 unless told otherwise' },
    { expected: BY_DATABASE, says: 'production runs PostgreSQL 17' },
    { expected: BY_OPTION, says: 'you asked for PostgreSQL 17' },
    { expected: BY_CONFIG, says: 'bfloo/config.yaml says PostgreSQL 17 for main and analytics' },
    {
      expected: { major: 18, because: { found: 'given' } } satisfies ExpectedMajor,
      says: 'the database in BFLOO_REPLAY_DATABASE_URL runs PostgreSQL 18'
    }
  ])('says $expected.because.found as $says', ({ expected, says }) => {
    expect(plain(becauseWords(expected))).toBe(says);
  });
});

// The problem `followedMajor` refuses a server of this version with; the test fails when it did
function refusedMajor(version: string): RunProblem {
  const followed = followedMajor(serverOf(version), GIVEN);
  if (!('problem' in followed)) {
    throw new Error('The major was not refused.');
  }
  return followed.problem;
}

describe('followedMajor', () => {
  test.each([15, 16, 17, 18])(
    'takes the major %i of a database given as the one expected',
    (major) => {
      expect(followedMajor(serverOf(`${major}.2`), GIVEN)).toEqual({
        expected: { major, because: { found: 'given' } }
      });
    }
  );

  test.each(['14.12', '19.0'])(
    'refuses PostgreSQL %s, which bfloo has no image for, with its address',
    (version) => {
      const problem = refusedMajor(version);

      expect(plain(problem.what)).toBe(
        `the throwaway database is PostgreSQL ${version}, and bfloo works with PostgreSQL 15 to 18`
      );
      expect(fieldsOf(problem)).toEqual([['address', '127.0.0.1:55440/replay']]);
      expect(plain(problem.next)).toBe(
        'give a PostgreSQL 15 to 18 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
      );
    }
  );
});
