// `replayShown` on a database it was given, against the run's PostgreSQL 16 and a real repository:
// the advisory lock two runs on one address take (as of 2026-11-23). While one replay runs, a
// second on the same address is refused as `no_database` (another bfloo run is using it), naming
// the address and never the password; the lock is free again once the first ends, whether it
// passed, failed or was refused for another reason; a database of its own and another database
// are no refusal for the lock, and an address that can't be reached is refused for it (as of
// 2026-11-28)

import { describe, expect, test } from 'bun:test';

import { readServer } from '@bfloo/database/connection/session';
import { closedPort, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { replayShown, type ServerReader } from './replaying.ts';
import type { ReplayExpectation, RunProblem } from './types.ts';

// What a replay gave
type Replay = Awaited<ReturnType<typeof replayShown>>;

// A repository with two commits on `main`
function twoCommits(): string {
  const repo = createRepo();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  return repo;
}

// A throwaway database given by address, as `throwawayOf` gives one
function givenOf(connection: DatabaseConnection, port?: number) {
  const settings = { ...settingsOf(connection), ...(port === undefined ? {} : { port }) };
  const { user, password = '', host, database } = settings;
  return {
    url: `postgresql://${user}:${encodeURIComponent(password)}@${host}:${settings.port}/${database}`,
    settings
  };
}

// A replay of `main~1` and `main` on a given database, with a migrate command that does nothing,
// which a replay of this level is happy with; `command` changes it
function replayOn(
  repo: string,
  given: ReturnType<typeof givenOf>,
  readVersion?: ServerReader,
  command = 'true',
  expected: ReplayExpectation = { major: 16, because: { found: 'default' } }
): Promise<Replay> {
  return replayShown(
    {
      repo,
      base: 'main~1',
      head: 'main',
      schemas: ['public'],
      command,
      shell: gitEnvironment(),
      environment: gitEnvironment(),
      timeLimit: 30_000
    },
    given,
    { image: 'postgres:16', expected },
    undefined,
    { base: 'main', startWord: 'base', head: 'feat/x' },
    readVersion
  );
}

// Two replays that overlap: the first is held in the middle of its run, at the moment it reads
// the server's version, by a version reader that makes the second replay then. Both are given
// back; the test fails when the first never got as far as reading the version
async function overlapped(
  repo: string,
  firstOn: ReturnType<typeof givenOf>,
  secondOn: ReturnType<typeof givenOf>
): Promise<{ first: Replay; second: Replay }> {
  const seen: Replay[] = [];
  const first = await replayOn(repo, firstOn, async (settings) => {
    seen.push(await replayOn(repo, secondOn));
    return readServer(settings);
  });
  const [second] = seen;
  if (second === undefined) {
    throw new Error('The first replay never read the server.');
  }
  return { first, second };
}

// What reads a server that runs PostgreSQL 18 whatever it runs, so the replay is stopped before
// its commands run
const readsEighteen: ServerReader = async (settings) => {
  const read = await readServer(settings);
  return 'server' in read
    ? { server: { ...read.server, versionNumber: 180_000, version: '18.0' } }
    : read;
};

// The problem a replay was refused with, with its kind; the test fails when it was not refused
function refusalOf(replayed: Replay): { kind: string; problem: RunProblem } {
  if (!('problem' in replayed)) {
    throw new Error('The replay was not refused.');
  }
  return replayed;
}

// What reads a server that runs the version given whatever it runs
function readsAs(versionNumber: number, version: string): ServerReader {
  return async (settings) => {
    const read = await readServer(settings);
    return 'server' in read ? { server: { ...read.server, versionNumber, version } } : read;
  };
}

describePostgres("the run's server", () => {
  describe('replayShown on a database given with no major named', () => {
    // What a review that was told no major is given: the database's own, read when it answers
    const FOLLOWS: ReplayExpectation = { follows: 'given' };

    test('takes the major the database runs as the one expected, whatever it is, and replays', async () => {
      const { connection } = await freshDatabase();

      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection),
        undefined,
        'true',
        FOLLOWS
      );

      expect(replayed).not.toHaveProperty('problem');
      expect(replayed).toHaveProperty('engineVersion');
    });

    test.each([
      { version: '15.4', number: 150_004 },
      { version: '17.2', number: 170_002 },
      { version: '18.0', number: 180_000 }
    ])('takes PostgreSQL $version as a major that is no mismatch', async ({ version, number }) => {
      const { connection } = await freshDatabase();

      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection),
        readsAs(number, version),
        'true',
        FOLLOWS
      );

      expect(replayed).not.toHaveProperty('problem');
      expect(replayed).toMatchObject({ engineVersion: version });
    });

    test.each([
      { version: '14.12', number: 140_012 },
      { version: '19.0', number: 190_000 }
    ])(
      'refuses PostgreSQL $version, which bfloo has no image for, before any command runs',
      async ({ version, number }) => {
        const { connection } = await freshDatabase();
        const repo = twoCommits();

        const replayed = await replayOn(
          repo,
          givenOf(connection),
          readsAs(number, version),
          'exit 3',
          FOLLOWS
        );
        const { kind, problem } = refusalOf(replayed);

        expect(kind).toBe('no_database');
        expect(plain(problem.what)).toBe(
          `the throwaway database is PostgreSQL ${version}, and bfloo works with PostgreSQL 15 to 18`
        );
      }
    );

    test('refuses a database of another major than an expected one, as a mismatch', async () => {
      const { connection } = await freshDatabase();

      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection),
        readsAs(170_000, '17.0'),
        'true',
        { major: 18, because: { found: 'option' } }
      );

      expect(plain(refusalOf(replayed).problem.what)).toBe(
        'the throwaway database is PostgreSQL 17, and you asked for PostgreSQL 18'
      );
    });
  });

  describe('replayShown on a given database, its address', () => {
    test.each([
      { query: '', says: 'no query' },
      { query: '?sslmode=disable', says: 'the parameter a started database’s ends with' },
      { query: '?application_name=x&sslmode=disable', says: 'a query of its own' }
    ])('reaches the command exactly as written, with $says', async ({ query }) => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);
      const written = `${given.url}${query}`;

      // A command that succeeds only when its address is the one written, character for character
      const replayed = await replayOn(
        twoCommits(),
        { ...given, url: written },
        undefined,
        `test "$DATABASE_URL" = "${written}"`
      );

      expect(replayed).not.toHaveProperty('problem');
    });

    test('is not the written address when the command is given another, which the test above would catch', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);

      const replayed = await replayOn(
        twoCommits(),
        { ...given, url: `${given.url}?sslmode=disable` },
        undefined,
        `test "$DATABASE_URL" = "${given.url}"`
      );

      expect(refusalOf(replayed).kind).toBe('replay_failed');
    });
  });

  describe('replayShown on a given database, locked', () => {
    test('refuses a second run on the address while the first runs, and lets a third in after', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);
      const repo = twoCommits();

      const { first, second } = await overlapped(repo, given, given);
      const third = await replayOn(repo, given);

      expect(first).not.toHaveProperty('problem');
      expect(third).not.toHaveProperty('problem');
      expect(refusalOf(second).kind).toBe('no_database');
      expect(plain(refusalOf(second).problem.what)).toBe(
        'another bfloo run is using the throwaway database'
      );
      expect(
        refusalOf(second).problem.fields?.map(({ label, value }) => [label, plain(value)])
      ).toEqual([['address', `${connection.host}:${connection.port}/${connection.database}`]]);
      expect(plain(refusalOf(second).problem.next)).toBe(
        'give each run its own database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
      );
    });

    test('never shows the user or the password in the refusal', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);

      const { second } = await overlapped(twoCommits(), given, given);
      const text = JSON.stringify(refusalOf(second));

      expect(text).toContain('another bfloo run');
      expect(text).not.toContain(connection.password);
      expect(text).not.toContain(encodeURIComponent(connection.password));
      expect(text).not.toContain(connection.user);
    });

    test('frees the lock when the first replay fails, as a command that exits with 3 does', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);
      const repo = twoCommits();

      const first = await replayOn(repo, given, undefined, 'exit 3');
      const next = await replayOn(repo, given);

      expect(refusalOf(first).kind).toBe('replay_failed');
      expect(next).not.toHaveProperty('problem');
    });

    test('frees the lock when the first replay is stopped before it starts, by a version it does not work with', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);
      const repo = twoCommits();

      const first = await replayOn(repo, given, readsEighteen);
      const next = await replayOn(repo, given);

      expect(refusalOf(first).kind).toBe('no_database');
      expect(next).not.toHaveProperty('problem');
    });

    test('frees the lock when the first replay throws', async () => {
      const { connection } = await freshDatabase();
      const given = givenOf(connection);
      const repo = twoCommits();

      const first = replayOn(repo, given, () => Promise.reject(new Error('boom')));

      await expect(first).rejects.toThrow('boom');

      const next = await replayOn(repo, given);

      expect(next).not.toHaveProperty('problem');
    });

    test('does not refuse a run on another database while the first runs', async () => {
      const one = await freshDatabase();
      const other = await freshDatabase();

      const { second } = await overlapped(
        twoCommits(),
        givenOf(one.connection),
        givenOf(other.connection)
      );

      expect(second).not.toHaveProperty('problem');
    });

    // An address that can't be reached gave no refusal of its own while the lock was only tried
    // for (the version read said it, as `replay_failed`); a run never replays without the lock
    // (as of 2026-11-28), so the lock's take says it, as `no_database`. The other locks that can't
    // be taken are in `replaying-lock.integration.spec.ts`
    test('refuses an address that can not be reached for the lock, with the reason the connection gave', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();
      const given = givenOf(connection, port);
      const repo = twoCommits();

      const refused = refusalOf(await replayOn(repo, given));

      expect(refused.kind).toBe('no_database');
      expect(plain(refused.problem.what)).toBe('the throwaway database could not be locked');
      expect(refused.problem.fields?.map(({ value }) => plain(value))).toEqual([
        `${connection.host}:${port} refused the connection`
      ]);
    });
  });
});
