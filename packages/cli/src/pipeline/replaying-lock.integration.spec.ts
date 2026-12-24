// `replayShown` on a database given by address, against the run's PostgreSQL 16 and a real
// repository, when the throwaway database's lock is not there for the whole run (as of
// 2026-11-28): a lock that can't be taken (an address that can't be reached, a server that
// refuses a setting the lock needs) refuses the run as `no_database` before any command runs; a
// lock lost while a command runs (its connection cut, or dropped by a network that says nothing)
// stops the run at its next step and gives no verdict, even when the command finishes, as
// `replay_failed`; and a lock gone with nothing heard is caught by the check before the outcome,
// a failed command's too; a read of the server's version that gets no answer in time right after
// the lock was taken says a pooler may have no server connection free (the lock lost meanwhile is
// said as lost instead), and any other failed read keeps its words

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readServer } from '@bfloo/database/connection/session';
import { closedPort, cuttingRelay, settingsOf } from '@bfloo/database/test/postgres.fixtures';
import {
  createRepo,
  type DatabaseConnection,
  describePostgres,
  freshDatabase,
  git,
  gitEnvironment,
  testRole
} from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import { duringCommand, gatedCommand, noLockHeld } from '../test/lock.fixtures.ts';
import { replayShown, type ServerReader } from './replaying.ts';
import type { RunProblem } from './types.ts';

// What a replay gave
type Replay = Awaited<ReturnType<typeof replayShown>>;

// A repository with two commits on `main`
function twoCommits(): string {
  const repo = createRepo();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  return repo;
}

// A throwaway database given by address, as `throwawayOf` gives one, here through the host and
// port given (a relay's, or a closed port)
function givenOf(
  connection: DatabaseConnection,
  at?: { host: string; port: number },
  login?: { user: string; password: string }
) {
  const settings = { ...settingsOf(connection, undefined, login), ...at };
  const { user, password = '', host, database } = settings;
  return {
    url: `postgresql://${user}:${encodeURIComponent(password)}@${host}:${settings.port}/${database}`,
    settings
  };
}

// A replay of `main~1` and `main` on a given database by the commands given; `onVersion` runs as
// the server's version is read, the last moment before any command, for a test to arrange what
// happens while they run; `reading` is what reads it, `readServer` unless a test gives its own
function replayOn(
  repo: string,
  given: ReturnType<typeof givenOf>,
  commands: { migrate: string; install?: string },
  onVersion?: () => void,
  reading: ServerReader = readServer
): Promise<Replay> {
  const readVersion: ServerReader = async (settings) => {
    onVersion?.();
    return reading(settings);
  };
  return replayShown(
    {
      repo,
      base: 'main~1',
      head: 'main',
      schemas: ['public'],
      command: commands.migrate,
      ...(commands.install === undefined ? {} : { install: commands.install }),
      shell: gitEnvironment(),
      environment: gitEnvironment(),
      timeLimit: 30_000
    },
    given,
    { image: 'postgres:16', expected: { major: 16, because: { found: 'default' } } },
    undefined,
    { base: 'main', startWord: 'base', head: 'feat/x' },
    readVersion
  );
}

// The problem a replay was refused or stopped with, and its kind; the test fails when the replay
// gave a verdict
function problemOf(replayed: Replay): { kind: string; problem: RunProblem } {
  if (!('problem' in replayed)) {
    throw new Error('The replay gave a verdict.');
  }
  return replayed;
}

// What a problem says in the fields it has, as `label: text` lines
function fieldsOf(problem: RunProblem): string[] {
  return (problem.fields ?? []).map(({ label, value }) => `${label}: ${plain(value)}`);
}

// A command that waits for the test to let it end, then writes a line to `ran` and ends with the
// exit code given (`gatedCommand`)
function slowCommand(exit = 0) {
  return gatedCommand(`echo run >> "{ran}"; exit ${exit}`);
}

describePostgres("the run's server", () => {
  describe('replayShown, a lock that can not be taken', () => {
    test('refuses an address that can not be reached, saying why, before any command runs', async () => {
      const { connection } = await freshDatabase();
      const port = await closedPort();
      const slow = slowCommand();

      const { kind, problem } = problemOf(
        await replayOn(twoCommits(), givenOf(connection, { host: connection.host, port }), {
          migrate: slow.command
        })
      );

      expect(kind).toBe('no_database');
      expect(plain(problem.what)).toBe('the throwaway database could not be locked');
      expect(fieldsOf(problem)).toEqual([`why: ${connection.host}:${port} refused the connection`]);
      // The connection's own next step first (as of 2026-12-23), then the choice of leaving the
      // variable unset
      expect(plain(problem.next)).toBe(
        'start PostgreSQL there, or check the host and port, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker.'
      );
      expect(existsSync(slow.started)).toBe(false);
    });

    test('refuses a server that refuses a setting the lock needs, with the reason it gave, before any command runs', async () => {
      const { connection, sql } = await freshDatabase();
      // A role that may not call set_config, as a locked-down server may make it
      await sql.query(
        'REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM PUBLIC'
      );
      const role = await testRole(connection, sql, 'app');
      const slow = slowCommand();

      const { kind, problem } = problemOf(
        await replayOn(twoCommits(), givenOf(connection, undefined, role), {
          migrate: slow.command
        })
      );

      expect(kind).toBe('no_database');
      expect(plain(problem.what)).toBe('the throwaway database could not be locked');
      expect(fieldsOf(problem).join('\n')).toContain('permission denied for function set_config');
      expect(existsSync(slow.started)).toBe(false);
    });
  });

  describe('replayShown, a lock lost during the run', () => {
    test('stops a run whose lock was cut while the migrate command ran, with no verdict, though the command finished', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowCommand();

      let cutting: Promise<Error | undefined> | undefined;
      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection, relay),
        { migrate: slow.command },
        () => {
          cutting = duringCommand(slow, async () => {
            relay.cut();
            await noLockHeld(sql);
          });
        }
      );
      const { kind, problem } = problemOf(replayed);

      expect(await cutting).toBeUndefined();
      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe("the throwaway database's lock was lost");
      expect(fieldsOf(problem)).toEqual([
        `address: ${relay.host}:${relay.port}/${connection.database}`,
        "why: the lock's connection ended before the run finished: the server, a pooler's idle limit or the network ended it"
      ]);
      expect(plain(problem.next)).toBe(
        "run it again, and if the lock is lost again, set BFLOO_REPLAY_DATABASE_URL to the database's direct address, or raise the pooler's idle limit for transactions (PgBouncer's idle_transaction_timeout)."
      );
      // The command that was running was let finish, and nothing ran after it: the head's run
      // never began
      expect(readFileSync(slow.ran, 'utf8')).toBe('run\n');
    });

    test('stops at the migrate command when the lock was cut while the install command ran', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowCommand();
      const migrated = join(slow.folder, 'migrated');

      let cutting: Promise<Error | undefined> | undefined;
      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection, relay),
        { install: slow.command, migrate: `touch "${migrated}"` },
        () => {
          cutting = duringCommand(slow, async () => {
            relay.cut();
            await noLockHeld(sql);
          });
        }
      );

      expect(await cutting).toBeUndefined();
      expect(plain(problemOf(replayed).problem.what)).toBe(
        "the throwaway database's lock was lost"
      );
      expect(existsSync(migrated)).toBe(false);
    });

    test('says the lock was lost, and not the command, when the command failed after the loss', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowCommand(3);

      let cutting: Promise<Error | undefined> | undefined;
      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection, relay),
        { migrate: slow.command },
        () => {
          cutting = duringCommand(slow, async () => {
            relay.cut();
            await noLockHeld(sql);
          });
        }
      );

      expect(await cutting).toBeUndefined();
      expect(plain(problemOf(replayed).problem.what)).toBe(
        "the throwaway database's lock was lost"
      );
    });

    test('catches, before the verdict, a lock whose connection the network dropped with no word, which nothing had heard', async () => {
      const { connection } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowCommand();

      // The lock's connection goes silent while the base's command runs; the others, made
      // after, pass as before, so the replay itself finishes
      let silencing: Promise<Error | undefined> | undefined;
      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection, relay),
        { migrate: slow.command },
        () => {
          silencing = duringCommand(slow, relay.silence);
        }
      );
      const { kind, problem } = problemOf(replayed);

      // The link that dropped everything ended, so the server's side of it goes too
      relay.cut();

      expect(await silencing).toBeUndefined();
      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe("the throwaway database's lock was lost");
      expect(fieldsOf(problem)[1]).toBe(
        "why: the check before the outcome could not confirm that the lock is still held (not held, or no answer in time), though its connection had not said it ended: a pooler's idle limit or the network may have dropped it"
      );
      // Both commits ran: nothing had told the run until the check
      expect(readFileSync(slow.ran, 'utf8')).toBe('run\nrun\n');
    }, 60_000);

    test('says the lock was lost, not the command, when the command failed on a database another run used and nothing had heard the loss', async () => {
      const { connection } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      const slow = slowCommand(3);

      let silencing: Promise<Error | undefined> | undefined;
      const replayed = await replayOn(
        twoCommits(),
        givenOf(connection, relay),
        { migrate: slow.command },
        () => {
          silencing = duringCommand(slow, relay.silence);
        }
      );
      const { kind, problem } = problemOf(replayed);

      // The link that dropped everything ended, so the server's side of it goes too
      relay.cut();

      expect(await silencing).toBeUndefined();
      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe("the throwaway database's lock was lost");
    }, 60_000);

    test('gives a verdict when the lock is held to the end, which the check confirms', async () => {
      const { connection } = await freshDatabase();
      const slow = slowCommand();
      slow.go();

      const replayed = await replayOn(twoCommits(), givenOf(connection), {
        migrate: slow.command
      });

      expect(replayed).not.toHaveProperty('problem');
    });
  });

  describe('replayShown, a read that gets no answer after the lock was taken', () => {
    test('says a pooler may have no server connection free, and to give it a pool of two or more or the direct address, when the read timed out', async () => {
      const { connection } = await freshDatabase();
      const slow = slowCommand();
      // What PgBouncer's wait limit gives a pool of one server connection the lock holds
      // (`query_wait_timeout`, measured on 2026-11-28): no answer in time
      const unanswered: ServerReader = async () => ({
        problem: { what: ["127.0.0.1:6432 didn't answer in time"], timedOut: true }
      });

      const { kind, problem } = problemOf(
        await replayOn(
          twoCommits(),
          givenOf(connection),
          { migrate: slow.command },
          undefined,
          unanswered
        )
      );

      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe('the throwaway database could not be read');
      expect(fieldsOf(problem)).toEqual([
        "why: 127.0.0.1:6432 didn't answer in time, and a pooler may have no server connection free beside the one the run's lock holds"
      ]);
      expect(plain(problem.next)).toBe(
        "give the pooler a pool of two or more server connections for this database (PgBouncer's default_pool_size), or set BFLOO_REPLAY_DATABASE_URL to the database's direct address."
      );
      expect(existsSync(slow.started)).toBe(false);
    });

    test('says the lock was lost, not that a pool may be full, when the lock was lost while the read waited', async () => {
      const { connection, sql } = await freshDatabase();
      const relay = await cuttingRelay(connection, undefined);
      // A read whose wait ends with the lock's connection cut, as a pooler's idle limit on the
      // lock's transaction would, before the wait limit ends the read
      const lostWhileWaiting: ServerReader = async () => {
        relay.cut();
        // The server's side ending is seen through its own query, which comes after the lock's
        // holder heard its socket close
        await noLockHeld(sql);
        return { problem: { what: ["127.0.0.1:6432 didn't answer in time"], timedOut: true } };
      };

      const { kind, problem } = problemOf(
        await replayOn(
          twoCommits(),
          givenOf(connection, relay),
          { migrate: slowCommand().command },
          undefined,
          lostWhileWaiting
        )
      );

      expect(kind).toBe('replay_failed');
      expect(plain(problem.what)).toBe("the throwaway database's lock was lost");
    });

    test('keeps its words for a read that failed for another reason', async () => {
      const { connection } = await freshDatabase();
      const refused: ServerReader = async () => ({
        problem: { what: ['127.0.0.1:6432 refused the connection'] }
      });

      const { problem } = problemOf(
        await replayOn(
          twoCommits(),
          givenOf(connection),
          { migrate: slowCommand().command },
          undefined,
          refused
        )
      );

      expect(fieldsOf(problem)).toEqual(['why: 127.0.0.1:6432 refused the connection']);
      expect(plain(problem.next)).toBe(
        'check the address in BFLOO_REPLAY_DATABASE_URL, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.'
      );
    });

    test('says the connection’s own next step first, then the choice of leaving the variable unset (as of 2026-12-23)', async () => {
      const { connection } = await freshDatabase();
      const missing: ServerReader = async () => ({
        problem: {
          what: ['127.0.0.1:5432 answered with an error: database "app" does not exist'],
          next: ["create it, or check the database's name"]
        }
      });

      const { problem } = problemOf(
        await replayOn(
          twoCommits(),
          givenOf(connection),
          { migrate: slowCommand().command },
          undefined,
          missing
        )
      );

      expect(plain(problem.next)).toBe(
        "create it, or check the database's name, or leave BFLOO_REPLAY_DATABASE_URL unset for bfloo to start a throwaway PostgreSQL with Docker."
      );
    });
  });
});
