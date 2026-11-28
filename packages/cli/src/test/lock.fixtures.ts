// Test only: what the specs of the throwaway database's lock share. A stand-in for
// `@bfloo/database`'s `takeLock` that takes a lock on any address and holds it for good, for the
// unit specs that give a replay a throwaway database by a made-up address and a fake version
// reader (pipeline/judge.unit.spec.ts): nothing is connected to, so what such a spec holds is what
// follows the lock. And a command that waits for the test to let it end, with the helpers that
// break the lock while it waits, for the specs of a lock lost during a run
// (pipeline/replaying-lock.integration.spec.ts, commands/review/lock.integration.spec.ts)

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { takeLock } from '@bfloo/database/connection/lock';
import { eventually, type freshDatabase, tempFolder } from '@bfloo/test-harness';

/**
 * Takes the lock whatever the address, with no connection: a lock that is held until it is
 * released, never lost, and that says it is held when asked.
 *
 * @returns A held lock, as `takeLock` gives one.
 */
export const alwaysHeld: typeof takeLock = () =>
  Promise.resolve({
    lock: {
      // Never settles: this lock is never lost
      lost: new Promise<void>(() => {}),
      holds: () => Promise.resolve(true),
      release: () => Promise.resolve()
    }
  });

/** A command that waits for the test to let it end (`gatedCommand`). */
export interface GatedCommand {
  /** The test's own folder, removed as the test ends. */
  folder: string;
  /** The file the command writes when it begins. */
  started: string;
  /** The file `{ran}` stands for in what the command runs once let go. */
  ran: string;
  /** The command's text. */
  command: string;
  /** Lets the command end: it runs what it was given after the wait. */
  go: () => void;
}

/**
 * Makes a command that writes `started` when it begins, waits until the test calls `go` (at most
 * a minute, so none hangs), and then runs `after`: the test decides when it ends, so it can break
 * the lock's connection while the command runs, never by a clock. Called inside a test.
 *
 * @param after - The shell text the command runs once let go; its exit code is the command's.
 * `{ran}` in it stands for a file of the test's own folder, where a test may write a line.
 * @returns The command, its folder, its `started` and `ran` files and `go`.
 */
export function gatedCommand(after: string): GatedCommand {
  const folder = tempFolder();
  const started = join(folder, 'started');
  const gone = join(folder, 'go');
  const ran = join(folder, 'ran');
  return {
    folder,
    started,
    ran,
    go: () => writeFileSync(gone, ''),
    command: `touch "${started}"; i=0; while [ ! -e "${gone}" ] && [ $i -lt 600 ]; do sleep 0.1; i=$((i+1)); done; ${after.replaceAll('{ran}', ran)}`
  };
}

/**
 * Waits until the server holds no advisory lock in the test's database: a connection cut is known
 * to the server too, which the lock's holder heard long before.
 *
 * @param sql - The test database's connection (`freshDatabase`'s `sql`).
 * @throws {Error} When a lock is still held at the end of the wait.
 */
export async function noLockHeld(
  sql: Awaited<ReturnType<typeof freshDatabase>>['sql']
): Promise<void> {
  await eventually(async () => {
    const { rows } = await sql.query(
      `SELECT count(*)::int AS held FROM pg_locks WHERE locktype = 'advisory'
       AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`
    );
    if (rows[0]?.held !== 0) {
      throw new Error('The server still holds an advisory lock.');
    }
  });
}

/**
 * Runs `act` once the command has started, then lets it end. It runs beside a replay or a review,
 * which the test awaits first, so it gives what went wrong rather than rejecting: a test asserts
 * the answer is `undefined`.
 *
 * @param gated - The command (`gatedCommand`).
 * @param act - What the test does while the command waits, to the lock or its connection.
 * @returns `undefined` when nothing went wrong; the error otherwise (the command never began, or
 * `act` threw).
 */
export function duringCommand(
  gated: GatedCommand,
  act: () => Promise<void> | void
): Promise<Error | undefined> {
  return eventually(
    () => {
      if (!existsSync(gated.started)) {
        throw new Error('The command has not started.');
      }
    },
    { timeout: 20_000 }
  )
    .then(async () => {
      await act();
      return undefined;
    })
    .catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))))
    .finally(gated.go);
}
