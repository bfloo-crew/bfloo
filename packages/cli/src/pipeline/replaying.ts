// The replay as `bfloo review` and `bfloo gate` run it: the throwaway database found (and locked
// against another run's use) or started, its PostgreSQL version read and held to the major the
// replay is expected to run on, the migrations replayed on it, each step shown on the run's
// checklist while it runs, and the database removed after when bfloo started it

import { type HeldLock, takeLock } from '@bfloo/database/connection/lock';
import { readServer } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { replayMigrations } from '../replay/replay.ts';
import type { Replayed, ReplayInput, ReplayProblem, Side } from '../replay/types.ts';
import { type Checklist, stepped, type StepWords } from './checklist.ts';
import { DATABASE_VARIABLE, REPLAY_LOCK_KEY } from './constants.ts';
import { replayProblemOf } from './replay-problem.ts';
import { lockedProblem } from './throwaway-lock.ts';
import { followedMajor, throwawayVersionProblem } from './throwaway-version.ts';
import { type StartedThrowaway, startThrowaway } from './throwaway.ts';
import type { EnvironmentGiven, ReplayExpectation, ReplayNames, RunProblem } from './types.ts';

/** What reads the server's facts, as `@bfloo/database`'s `readServer` does; a spec gives a fake. */
export type ServerReader = typeof readServer;

/** What a replay gives: the database after each commit, and the PostgreSQL version it ran on. */
export interface ReplayedOn extends Replayed {
  /**
   * The throwaway server's version as it names it, such as `16.11` (`ServerFacts.version`), read
   * before the team's commands ran (as of 2026-11-23).
   */
  engineVersion: string;
}

/**
 * Why a replay could not be made: `no_database` when there was no throwaway database to replay on,
 * one on another PostgreSQL major than the replay is expected to run on or one another bfloo run
 * is using, `replay_failed` when the replay itself stopped (the `--json` kinds of `JsonProblem`).
 */
export interface ReplayFailure {
  /** What kind of problem it is. */
  kind: 'no_database' | 'replay_failed';
  /** What is wrong and what to do about it, as a `RunProblem`. */
  problem: RunProblem;
}

// The words of the step that starts a throwaway database: as pulling the image can take minutes,
// the running words say so
const STARTING: StepWords = {
  running:
    'Starting a throwaway PostgreSQL with Docker (the first time, this may be pulling the image)…',
  done: 'Started a throwaway PostgreSQL',
  failed: 'Could not start a throwaway PostgreSQL'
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
 * and the replay stops; one that stops before its first run (the database runs another PostgreSQL
 * major than expected, holds a table, or a ref names no commit) ends a line of its own as failed.
 * The server's version is read once it answers and before any command runs (as of 2026-11-23).
 * It does not finish the checklist: the command does, after its own steps, and prints the
 * replay's problem, which this only returns.
 *
 * Given an address, the replay runs on that database, after an advisory lock on it (`takeLock`
 * with `REPLAY_LOCK_KEY`) is taken, held by a transaction open on a connection of its own until
 * the replay ends, whatever way it ends (as of 2026-11-28): another bfloo run holding it refuses
 * this one as `no_database` (`lockedProblem`), before the database is read. The lock is no
 * refusal when it can't be tried, as the address can't be reached: the version read next says
 * why. A transaction pooler keeps one server connection for a transaction's length, and so the
 * lock: the specs run the replay through PgBouncer in transaction mode (`pooler.docker.spec.ts` of
 * the review command, as of 2026-11-28), not through Supavisor or Neon's pooler. The replay does
 * not read `HeldLock.lost` yet.
 * TODO(replay): stop the run when the lock is lost (as of 2026-11-28; card #90, third commit).
 *
 * Given none (`start`), bfloo starts a throwaway PostgreSQL with Docker first (`startThrowaway`),
 * which may pull the image, and removes it when the replay ends, whatever way it ends; it needs no
 * lock, as no other run has its address.
 *
 * @param input - What the replay is given (`replayMigrations`), less the database and the
 * progress hook: its `shell` is what bfloo's own programs run with, docker here and git in the
 * replay, and its `environment` what the team's commands start from (as of 2026-11-23).
 * @param throwaway - The database's address and settings (`throwawayOf`); or `start`, for bfloo to
 * start one.
 * @param on - What the throwaway must be: `image`, the Docker image to start the database from,
 * used with `start`; `from`, who chose it (`ThrowawaySource`, as of 2026-11-28; the pinned
 * image when left out), which a mismatch's next step names the way to change; and `expected`,
 * the PostgreSQL major it must run and why it is expected (`ReplayExpectation`), which the
 * server's own is held to: for a database given with no major named it is that database's own,
 * read in step 2a, so it is no mismatch and only a major bfloo has no image for is refused
 * (`followedMajor`).
 * @param shown - The run's checklist; left out, as for `--json` or in a spec: none is shown.
 * @param names - What the base's and the head's steps are called.
 * @param readVersion - What reads the server's version, `readServer`; a spec gives a fake, as no
 * spec starts a PostgreSQL of another version.
 * @param given - What a gate's commands were given, told as data so an error naming one says
 * what it had (`replayProblemOf`); left out for a review's, which says nothing of it.
 * @returns The database after each commit and the PostgreSQL version it ran on; or why the replay
 * stopped, a throwaway on another major than expected (`throwawayVersionProblem`), or a
 * given one another run holds the lock of (`lockedProblem`), said as `no_database`.
 */
export async function replayShown(
  input: Omit<ReplayInput, 'settings' | 'url' | 'onStart'>,
  throwaway: { url: string; settings: Settings } | { start: true },
  on: { image: string; from?: 'option' | 'config' | 'pinned'; expected: ReplayExpectation },
  shown: Checklist | undefined,
  names: ReplayNames,
  readVersion: ServerReader = readServer,
  given?: EnvironmentGiven
): Promise<ReplayedOn | ReplayFailure> {
  // 1. The database: the one given, locked against another run's use and said as used, or one
  // started. A lock that can't be tried (the address can't be reached) is no refusal: the server's
  // version read next says why, in its own words
  let started: StartedThrowaway | undefined;
  let lock: HeldLock | undefined;
  let database: { url: string; settings: Settings };
  if ('start' in throwaway) {
    const made = await stepped(shown, STARTING, () => startThrowaway(input.shell, on.image));
    if ('problem' in made) {
      return { kind: 'no_database', problem: made.problem };
    }
    started = made;
    database = made;
  } else {
    const using = shown?.task('Using the database…');
    const locked = await takeLock(throwaway.settings, REPLAY_LOCK_KEY);
    if ('taken' in locked) {
      using?.fail(`Could not use the database in ${DATABASE_VARIABLE}`);
      return { kind: 'no_database', problem: lockedProblem(throwaway.settings) };
    }
    lock = 'lock' in locked ? locked.lock : undefined;
    using?.succeed(`Used the database in ${DATABASE_VARIABLE}`);
    database = throwaway;
  }

  // 2. The version the server runs and the migrations replayed, the step of each commit started as
  // its run begins, and a database bfloo started removed and the lock on one given released after,
  // on every path
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  const running: { end?: (failed: boolean) => void } = {};
  const begin = (at: Side) => {
    running.end?.(false);
    const words = migratingAt(at === 'base' ? names.base : names.head);
    const task = shown?.task(words.running);
    running.end = (failed) => (failed ? task?.fail(words.failed) : task?.succeed(words.done));
  };
  let replayed: Replayed | { problem: ReplayProblem };
  let engineVersion: string;
  try {
    // 2a. The server asked what it is before a team's command runs, and held to the major the
    // replay is expected to run on (`throwawayVersionProblem`); a server that can't be asked is a
    // database that can't be read, and a line of its own ends as failed for either, as no run began
    const asked = await readVersion(database.settings);
    if ('problem' in asked) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      return {
        kind: 'replay_failed',
        problem: replayProblemOf({ found: 'unreadable', why: asked.problem.what }, names)
      };
    }
    // For a database given with no major named, the expected major is its own, read here
    // (`followedMajor`): bfloo has no image for another, and nothing is a mismatch
    const major =
      'follows' in on.expected
        ? followedMajor(asked.server, database.settings)
        : { expected: on.expected };
    if ('problem' in major) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      return { kind: 'no_database', problem: major.problem };
    }
    const wrongMajor = throwawayVersionProblem(
      asked.server,
      database.settings,
      started === undefined
        ? { found: 'given' }
        : { found: 'started', image: on.image, from: on.from ?? 'pinned' },
      major.expected
    );
    if (wrongMajor !== undefined) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      return { kind: 'no_database', problem: wrongMajor };
    }
    engineVersion = asked.server.version;

    // 2b. The migrations replayed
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
    await lock?.release();
  }

  // 3. A replay that stopped is said by its caller, after the failed step, in words
  return 'problem' in replayed
    ? { kind: 'replay_failed', problem: replayProblemOf(replayed.problem, names, given) }
    : { ...replayed, engineVersion };
}
