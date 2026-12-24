// The replay as `bfloo review` and `bfloo gate` run it: the throwaway database found (and locked
// against another run's use) or started, its PostgreSQL version read and held to the major the
// replay is expected to run on, the migrations replayed on it, each step shown on the run's
// checklist while it runs, and the database removed after when bfloo started it

import { type HeldLock, takeLock } from '@bfloo/database/connection/lock';
import { readServer } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { failedAtStartWithExit } from '../replay/failed-at-start.ts';
import { replayMigrations } from '../replay/replay.ts';
import type { Replayed, ReplayInput, ReplayProblem, Side } from '../replay/types.ts';
import type { ImageFrom, RecordImage } from '../review/types.ts';
import { type Checklist, stepped, type StepWords } from './checklist.ts';
import { DATABASE_VARIABLE, REPLAY_LOCK_KEY } from './constants.ts';
import { areFirstMigrations } from './migration-files.ts';
import { type PoolerName, poolerOf } from './pooler-address.ts';
import { replayProblemOf } from './replay-problem.ts';
import { targetEncodingOf, throwawayEncodingProblem } from './throwaway-encoding.ts';
import {
  lockedProblem,
  lockFailedProblem,
  type LockLoss,
  lockLostProblem
} from './throwaway-lock.ts';
import { followedMajor, throwawayVersionProblem } from './throwaway-version.ts';
import { type StartedThrowaway, startThrowaway } from './throwaway.ts';
import type { EnvironmentGiven, ReplayExpectation, ReplayNames, RunProblem } from './types.ts';

/** What reads the server's facts, as `@bfloo/database`'s `readServer` does; a spec gives a fake. */
export type ServerReader = typeof readServer;

/** What takes the lock on a given database, `takeLock` of `@bfloo/database`; a spec gives one. */
export type LockTaker = typeof takeLock;

/** What says which transaction pooler an address is, as `poolerOf` does; a spec gives a fake. */
export type PoolerRecogniser = (address: { host: string; port: number }) => PoolerName | undefined;

/**
 * What a replay gives: the database after each commit, whether the base was taken as an empty
 * database (`Replayed.baseTakenAsEmpty`, as of 2026-12-23), the PostgreSQL version it ran on and
 * the image it was started from.
 */
export interface ReplayedOn extends Replayed {
  /**
   * The throwaway server's version as it names it, such as `16.11` (`ServerFacts.version`), read
   * before the team's commands ran (as of 2026-11-23).
   */
  engineVersion: string;
  /**
   * The encoding of the database the replay ran in, as the server names it (`server_encoding`,
   * `UTF8`, `LATIN1`), read with the version before the team's commands ran (as of 2026-12-11).
   */
  encoding: string;
  /**
   * The image bfloo started the throwaway from, who chose it and the digest Docker reported for
   * the started container's image; `null` when the database was given, as nothing was started
   * (as of 2026-11-30).
   */
  image: RecordImage | null;
}

/**
 * Why a replay could not be made: `no_database` when there was no throwaway database to replay on,
 * one on another PostgreSQL major than the replay is expected to run on, one in another encoding
 * than the target (as of 2026-12-11) or one another bfloo run is using, `replay_failed` when the
 * replay itself stopped (the `--json` kinds of `JsonProblem`).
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

// The words a base's step ends with when it was taken as an empty database (as of 2026-12-23): no
// migration ran there, so the line never says it ran any
function noMigrationsAt(name: string): string {
  return `${name} has no migrations yet: an empty database`;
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
 * this one as `no_database` (`lockedProblem`), before the database is read. A transaction pooler
 * keeps one server connection for a transaction's length, and so the lock: the specs run the
 * replay through PgBouncer in transaction mode (`pooler.docker.spec.ts` of the review command, as
 * of 2026-11-28), not through Supavisor or Neon's pooler.
 *
 * A lock that can't be taken at all (the address can't be reached, the server refuses a setting
 * the lock needs, a pooler in statement mode refuses its transaction) refuses the run as
 * `no_database` before any command runs (`lockFailedProblem`, as of 2026-11-28): a run never
 * replays on a given database without holding the lock. A lock lost during the run ends it with
 * no verdict, as `replay_failed` (`lockLostProblem`): the replay hears `HeldLock.lost` and is
 * stopped at its next step (`ReplayInput.stop`), a migrate command running when the lock was lost
 * is let finish and its result not used, and before any outcome, a replay that ended in a problem
 * of its own too, the lock is asked after (`HeldLock.holds`), as a connection the network dropped
 * silently may go unheard for minutes and a replay on a database another run used fails for
 * reasons that are not the team's. A migrate command that fails on a given address that is a
 * transaction pooler bfloo recognises (`poolerOf`) says in its next step that the tool may need a
 * direct address. A command that fails at the start commit with an exit code (never a signal, a
 * time limit or an interrupt), when that commit holds no migration file and the head holds some
 * (`areFirstMigrations`, asked of the two trees only then and once, as of 2026-12-04), is no
 * problem when the failed command made no table in the schemas compared, no enum type, and none of
 * the schemas the config lists (as of 2026-12-23): the start commit is taken as an empty
 * database, its step on the checklist ends as `main has no migrations yet: an empty database`
 * (never as having run migrations), the head is replayed on the same database, and
 * `baseTakenAsEmpty` is `true`; a head command that then fails has an error that says too that
 * the start commit's command failed (`CommandProblem.baseTakenAsEmpty`). When the command made a
 * table, an enum type or a listed schema, the run stops with the command's own error, which says
 * in its next step that the start commit may have none to run yet and links the manual's section
 * on it. The read of the server's version that gets no answer in time right after
 * the lock was taken says a pooler may have no server connection free beside the lock's, and to
 * give it a pool of two or more or the direct address (`poolMayBeFull`, as of 2026-11-28):
 * PgBouncer with a pool of one ends that read with its own `query_wait_timeout` error.
 *
 * Given none (`start`), bfloo starts a throwaway PostgreSQL with Docker first (`startThrowaway`),
 * which may pull the image, and removes it when the replay ends, with a result, a problem or a
 * throw (a signal ends the process first, and the next run's `startThrowaway` removes it, as of
 * 2026-12-04); it needs no lock, as no other run has its address.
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
 * (`followedMajor`). When the expectation's cause is the database a gate checks, it also says the
 * encoding that database is in (`targetEncodingOf`, as of 2026-12-11), which every throwaway is
 * held to: a database bfloo starts is made in it when its image's is another (`startThrowaway`),
 * and any database must be in it (`throwawayEncodingProblem`, step 2a).
 * @param shown - The run's checklist; left out, as for `--json` or in a spec: none is shown.
 * @param names - What the base's and the head's steps are called.
 * @param readVersion - What reads the server's version, `readServer`; a spec gives a fake, as no
 * spec starts a PostgreSQL of another version.
 * @param given - What a gate's commands were given, told as data so an error naming one says
 * what it had (`replayProblemOf`); left out for a review's, which says nothing of it.
 * @param recognise - What says which transaction pooler the address is, `poolerOf`; a spec gives
 * a fake, as no spec can reach a Neon or Supabase pooler or connect to a host name that is not its
 * own machine's.
 * @param lockWith - What takes the lock on a given database, `takeLock`; a spec that gives a
 * made-up address gives a fake.
 * @returns The database after each commit and whether the base was taken as empty, the PostgreSQL
 * version it ran on and the image it was started from (`image`, `null` for a database given; as of
 * 2026-11-30), and the encoding it ran in (`encoding`); or why the replay stopped, a throwaway on
 * another major than expected (`throwawayVersionProblem`), a given one in another encoding than the
 * target (`throwawayEncodingProblem`), or a given one another run holds the lock of
 * (`lockedProblem`) or whose lock could not be taken (`lockFailedProblem`), said as `no_database`;
 * or a lock lost, said as `replay_failed`.
 */
export async function replayShown(
  input: Omit<ReplayInput, 'settings' | 'url' | 'onStart' | 'firstMigrations' | 'onBaseEmpty'>,
  throwaway: { url: string; settings: Settings } | { start: true },
  on: { image: string; from?: ImageFrom; expected: ReplayExpectation },
  shown: Checklist | undefined,
  names: ReplayNames,
  readVersion: ServerReader = readServer,
  given?: EnvironmentGiven,
  recognise: PoolerRecogniser = poolerOf,
  lockWith: LockTaker = takeLock
): Promise<ReplayedOn | ReplayFailure> {
  // 1. The database: the one given, locked against another run's use and said as used, or one
  // started in the encoding the target is in, when there is a target. A lock that can't be taken
  // (the address can't be reached, a setting the lock needs is refused, a pooler refuses its
  // transaction) refuses the run, in the failure's own words: a run never replays on a given
  // database without holding the lock
  const target = targetEncodingOf(on.expected);
  let started: StartedThrowaway | undefined;
  let lock: HeldLock | undefined;
  let database: { url: string; settings: Settings };
  if ('start' in throwaway) {
    const made = await stepped(shown, STARTING, () =>
      startThrowaway(input.shell, on.image, input.timeLimit, target?.encoding)
    );
    if ('problem' in made) {
      return { kind: 'no_database', problem: made.problem };
    }
    started = made;
    database = made;
  } else {
    const using = shown?.task('Using the database…');
    const locked = await lockWith(throwaway.settings, REPLAY_LOCK_KEY);
    if ('taken' in locked) {
      using?.fail(`Could not use the database in ${DATABASE_VARIABLE}`);
      return { kind: 'no_database', problem: lockedProblem(throwaway.settings) };
    }
    if ('problem' in locked) {
      using?.fail(`Could not use the database in ${DATABASE_VARIABLE}`);
      return { kind: 'no_database', problem: lockFailedProblem(locked.problem) };
    }
    lock = locked.lock;
    using?.succeed(`Used the database in ${DATABASE_VARIABLE}`);
    database = throwaway;
  }

  // 2. The version the server runs and the migrations replayed, the step of each commit started as
  // its run begins, and a database bfloo started removed and the lock on one given released after,
  // on every path
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  const running: { end?: (failed: boolean) => void } = {};
  // Where the started image came from, the pinned one when no option or config named another
  const imageFrom = on.from ?? 'pinned';
  // Whether the base was taken as an empty database, which the base's step is ended with before
  // the head's begins (as of 2026-12-23)
  const emptied = { base: false };
  const begin = (at: Side) => {
    running.end?.(false);
    const words = migratingAt(at === 'base' ? names.base : names.head);
    const task = shown?.task(words.running);
    running.end = (failed) => {
      if (failed) {
        task?.fail(words.failed);
      } else {
        task?.succeed(at === 'base' && emptied.base ? noMigrationsAt(names.base) : words.done);
      }
    };
  };
  // Whether the migrations are a project's first ones, read from the two commits' trees only when
  // the replay asks, after a command failed at the base with an exit code, and once: the problem's
  // hint asks it again when the base was not taken as empty (as of 2026-12-23)
  let first: boolean | undefined;
  const firstMigrations = (): boolean => {
    first ??= areFirstMigrations(input.repo, input.base, input.head, input.shell);
    return first;
  };
  let replayed: Replayed | { problem: ReplayProblem };
  let engineVersion: string;
  let encoding: string;
  // The loss of the lock, heard from its connection as it happens: set once, never unset, and read
  // at each step's edge (`stop`) and at the end
  const heard = { lost: false };
  void lock?.lost.then(() => {
    heard.lost = true;
  });
  try {
    // 2a. The server asked what it is before a team's command runs, and held to the major the
    // replay is expected to run on (`throwawayVersionProblem`) and to the encoding the target is
    // in (`throwawayEncodingProblem`, as of 2026-12-11), a database bfloo started as much as one
    // given: a started one is made in it, so it should never fail the check. A server that can't
    // be asked is a database that can't be read, and a line of its own ends as failed for either,
    // as no run began. A lock lost meanwhile is the finding, as its connection's end may be what
    // the read waited on: heard, or, for a read that got no answer in time, found by asking the
    // lock's own connection (`HeldLock.holds`), so no event's timing decides it. Otherwise, no
    // answer in time with the lock taken through this very address (a database bfloo started takes
    // none) may be a pooler with no server connection free beside the lock's (`poolMayBeFull`, as
    // of 2026-11-28)
    const asked = await readVersion(database.settings);
    if ('problem' in asked) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      const unanswered = lock !== undefined && asked.problem.timedOut === true;
      if (heard.lost || (unanswered && lock !== undefined && !(await lock.holds()))) {
        return { kind: 'replay_failed', problem: lockLostProblem(database.settings, 'connection') };
      }
      return {
        kind: 'replay_failed',
        problem: replayProblemOf(
          {
            found: 'unreadable',
            why: asked.problem.what,
            ...(asked.problem.next === undefined ? {} : { next: asked.problem.next }),
            ...(unanswered ? { poolMayBeFull: true as const } : {})
          },
          names
        )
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
        : { found: 'started', image: on.image, from: imageFrom },
      major.expected
    );
    if (wrongMajor !== undefined) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      return { kind: 'no_database', problem: wrongMajor };
    }
    const wrongEncoding = throwawayEncodingProblem(asked.server, database.settings, target);
    if (wrongEncoding !== undefined) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
      return { kind: 'no_database', problem: wrongEncoding };
    }
    engineVersion = asked.server.version;
    encoding = asked.server.encoding;

    // 2b. The migrations replayed
    replayed = await replayMigrations({
      ...input,
      url: database.url,
      settings: database.settings,
      onStart: begin,
      firstMigrations,
      onBaseEmpty: () => {
        emptied.base = true;
      },
      stop: () => heard.lost
    });

    // 2c. Before any outcome, the lock proved still held by a query on its own connection: a
    // connection the network dropped without a word is heard through `lost` only when TCP
    // keep-alive hears it, which may take minutes. A replay that ended in a problem of its own is
    // asked too: a run that saw another run's tables fails for reasons that are not the team's,
    // and the lost lock is the finding then
    let loss: LockLoss | undefined = heard.lost ? 'connection' : undefined;
    if (loss === undefined && lock !== undefined) {
      const holds = await lock.holds();
      // A loss heard while the question was asked is the connection's, as the question then had
      // no answer to give
      if (!holds) {
        loss = heard.lost ? 'connection' : 'check';
      }
    }

    // The last step ended as the replay ends, before the database is removed, so its time is the
    // migrations' alone; a replay that stopped before its first run (a database that holds a
    // table or can't be read, a ref that names no commit) had no step to fail, so its own line
    // ends as failed. A lost lock fails the step it was found at, and ends the run: no verdict,
    // whatever the replay gave
    if (running.end === undefined && ('problem' in replayed || loss !== undefined)) {
      shown?.task(PREPARING.running).fail(PREPARING.failed);
    }
    running.end?.('problem' in replayed || loss !== undefined);
    if (loss !== undefined) {
      return { kind: 'replay_failed', problem: lockLostProblem(database.settings, loss) };
    }
  } finally {
    await started?.remove();
    await lock?.release();
  }

  // 3. A replay that stopped is said by its caller, after the failed step, in words; a failed
  // migrate command on an address that is a transaction pooler bfloo recognises says so, as the
  // team's tool may need the direct address (`poolerOf`); a command that failed at the start
  // commit with an exit code is told the migrations may be the project's first (as of 2026-12-04),
  // asked of the two trees only then, so a run that passes lists none; one that made nothing was
  // taken as an empty database and is no problem (as of 2026-12-23), so this is the one that made
  // a table, an enum type or a schema the config lists
  if ('problem' in replayed) {
    const { problem } = replayed;
    const pooler = started === undefined ? recognise(database.settings) : undefined;
    return {
      kind: 'replay_failed',
      problem: replayProblemOf(problem, names, given, {
        ...(pooler === undefined ? {} : { pooler }),
        firstMigrations: failedAtStartWithExit(problem) && firstMigrations()
      })
    };
  }
  return {
    ...replayed,
    engineVersion,
    encoding,
    image:
      started === undefined ? null : { name: on.image, digest: started.digest, from: imageFrom }
  };
}
