// The replay as `bfloo review` and `bfloo gate` run it: the throwaway database found or started, the
// migrations replayed on it, each step shown on the run's checklist while it runs, and the database
// removed after when bfloo started it

import type { Settings } from '@bfloo/database/connection/settings';
import type { Words } from '@bfloo/words';

import { replayMigrations } from '../replay/replay.ts';
import type { Replayed, ReplayInput, Side } from '../replay/types.ts';
import { type Checklist, stepped, type StepWords } from './checklist.ts';
import { DATABASE_VARIABLE } from './constants.ts';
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

/** What the steps of a replay are called: the base and the head, as a person names them. */
export interface ReplayNames {
  /** The base, as typed: `main`. */
  base: string;
  /** The head, as shown: the branch's name for a head given as `HEAD`. */
  head: string;
}

// The words of the step that starts a throwaway database: as pulling the image can take minutes,
// the running words say so
const STARTING: StepWords = {
  running:
    'Starting a throwaway PostgreSQL 16 with Docker (the first time, this may be pulling the image)…',
  done: 'Started a throwaway PostgreSQL 16',
  failed: 'Could not start a throwaway PostgreSQL 16'
};

// The words of the line that ends as failed when the replay stops before its first run (its
// `done` is never shown: the line exists only when it failed)
const PREPARING: Pick<StepWords, 'running' | 'failed'> = {
  running: 'Preparing the replay…',
  failed: 'Could not prepare the replay'
};

// The words of the step that runs the migrations at one commit, named as a person names it
function migratingAt(name: string): StepWords {
  return {
    running: `Running the migrations at ${name}…`,
    done: `Ran the migrations at ${name}`,
    failed: `The migrations at ${name} failed`
  };
}

/**
 * Replays the team's migrations at a base and a head commit on the throwaway database, each step a
 * line on the checklist while it runs (`checklistOf`): the database started (or the one given
 * said), the migrations at the base, the migrations at the head. A step that fails ends as failed
 * and the replay stops; one that stops before its first run (the database holds a table, or a ref
 * names no commit) ends a line of its own as failed. It does not finish the checklist: the command
 * does, after its own steps, and prints the replay's problem, which this only returns.
 *
 * Given an address, the replay runs on that database. Given none (`start`), bfloo starts a
 * throwaway PostgreSQL with Docker first (`startThrowaway`), which may pull the image, and removes
 * it when the replay ends, whatever way it ends.
 *
 * @param input - What the replay is given (`replayMigrations`), less the database and the
 * progress hook.
 * @param throwaway - The database's address and settings (`throwawayOf`); or `start`, for bfloo to
 * start one.
 * @param image - The Docker image to start the database from, used with `start`.
 * @param shown - The run's checklist; left out, as for `--json` or in a spec: none is shown.
 * @param names - What the base's and the head's steps are called.
 * @returns The database after each commit; or why the replay stopped.
 */
export async function replayShown(
  input: Omit<ReplayInput, 'settings' | 'url' | 'onStart'>,
  throwaway: { url: string; settings: Settings } | { start: true },
  image: string,
  shown: Checklist | undefined,
  names: ReplayNames
): Promise<Replayed | ReplayProblem> {
  // 1. The database: the one given, said as used, or one started
  let started: StartedThrowaway | undefined;
  let database: { url: string; settings: Settings };
  if ('start' in throwaway) {
    const made = await stepped(shown, STARTING, () => startThrowaway(input.shell, image));
    if ('problem' in made) {
      return { kind: 'no_database', problem: made.problem };
    }
    started = made;
    database = made;
  } else {
    shown?.task('Using the database…').succeed(`Used the database in ${DATABASE_VARIABLE}`);
    database = throwaway;
  }

  // 2. The migrations replayed, the step of each commit started as its run begins, and a database
  // bfloo started removed after, on every path
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  const running: { end?: (failed: boolean) => void } = {};
  const begin = (at: Side) => {
    running.end?.(false);
    const words = migratingAt(at === 'base' ? names.base : names.head);
    const task = shown?.task(words.running);
    running.end = (failed) => (failed ? task?.fail(words.failed) : task?.succeed(words.done));
  };
  let replayed: Replayed | { problem: Words };
  try {
    replayed = await replayMigrations({
      ...input,
      url: database.url,
      settings: database.settings,
      onStart: begin
    });

    // The last step ended as the replay ends, before the database is removed, so its time is the
    // migrations' alone; a replay that stopped before its first run (a database that holds a
    // table or can't be read, a ref that names no commit) had no step to fail, so its own line
    // ends as failed
    if (running.end === undefined && 'problem' in replayed) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
    }
    running.end?.('problem' in replayed);
  } finally {
    await started?.remove();
  }

  // 3. A replay that stopped is said by its caller, after the failed step
  return 'problem' in replayed ? { kind: 'replay_failed', problem: replayed.problem } : replayed;
}
