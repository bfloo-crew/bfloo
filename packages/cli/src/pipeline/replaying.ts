// The replay as `bfloo review` and `bfloo gate` run it: the throwaway database found or started, the
// migrations replayed on it, with a spinner for a person while they run, and the database removed
// after when bfloo started it

import type { Settings } from '@bfloo/database/connection/settings';
import type { Words } from '@bfloo/words';

import type { Context, Format } from '../program/types.ts';
import { replayMigrations } from '../replay/replay.ts';
import type { Replayed, ReplayInput } from '../replay/types.ts';
import { type StartedThrowaway, startThrowaway } from './throwaway.ts';

/**
 * Why a replay could not be made: `no_database` when there was no throwaway database to replay on,
 * `replay_failed` when the replay itself stopped (the `--json` kinds of `JsonProblem`).
 */
export interface ReplayProblem {
  /** What kind of problem it is. */
  kind: 'no_database' | 'replay_failed';
  /** What is wrong and what to do about it, in a person's words. */
  problem: Words;
}

/**
 * Replays the team's migrations at a base and a head commit on the throwaway database, a spinner
 * on stderr while they run for a person (`text`); none for `--json`, whose output is for a program.
 * It ends when the replay does, and says so on a replay that stopped.
 *
 * Given an address, the replay runs on that database. Given none (`start`), bfloo starts a
 * throwaway PostgreSQL with Docker first (`startThrowaway`), which may pull the image, and removes
 * it when the replay ends, whatever way it ends.
 *
 * @param input - What the replay is given (`replayMigrations`), less the database.
 * @param throwaway - The database's address and settings (`throwawayOf`); or `start`, for bfloo to
 * start one.
 * @param image - The Docker image to start the database from, used with `start`.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param progress - The context's way to start a spinner; left out, as in a spec: none.
 * @returns The database after each commit; or why the replay stopped.
 */
export async function replayShown(
  input: Omit<ReplayInput, 'settings' | 'url'>,
  throwaway: { url: string; settings: Settings } | { start: true },
  image: string,
  format: Format,
  progress: Context['progress']
): Promise<Replayed | ReplayProblem> {
  // 1. The spinner, transient: the report takes its place. A database to start is said first, as
  // pulling the image can take minutes
  const shown = format === 'text' ? progress?.({ transient: true }) : undefined;
  const task = shown?.task(
    'start' in throwaway
      ? 'Starting a throwaway PostgreSQL with Docker (the first time, this may be pulling the image)…'
      : 'Replaying the migrations…'
  );

  // 2. The database: the one given, or one started
  let started: StartedThrowaway | undefined;
  let database: { url: string; settings: Settings };
  if ('start' in throwaway) {
    const made = await startThrowaway(input.shell, image);
    if ('problem' in made) {
      task?.fail('No throwaway database');
      await shown?.finish();
      return { kind: 'no_database', problem: made.problem };
    }
    started = made;
    database = made;
    task?.update('Replaying the migrations…');
  } else {
    database = throwaway;
  }

  // 3. The migrations replayed, and a database bfloo started removed after, on every path
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  let replayed: Replayed | { problem: Words };
  try {
    replayed = await replayMigrations({ ...input, url: database.url, settings: database.settings });
  } finally {
    await started?.remove();
  }

  // 4. The spinner ended as the replay went, and a replay that stopped said
  if ('problem' in replayed) {
    task?.fail('The replay stopped');
  } else {
    task?.succeed('Replayed the migrations');
  }
  await shown?.finish();
  return 'problem' in replayed ? { kind: 'replay_failed', problem: replayed.problem } : replayed;
}
