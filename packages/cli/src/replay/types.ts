// The shape of a replay: what it is given, and what it gives back for the base and the head

import type { Settings } from '@bfloo/database/connection/settings';
import type { Words } from '@bfloo/words';

import type { LeftOutPlace, Snapshot } from '../snapshot/types.ts';

/** What a replay is given. */
export interface ReplayInput {
  /** The repository's folder. */
  repo: string;
  /**
   * The commit the replay starts from: a ref the repository has. A review's merge base, a gate's
   * deployed commit (as of 2026-11-23).
   */
  base: string;
  /** The pull request's head: a ref the repository has. */
  head: string;
  /** The team's migrate command, run in a checkout of each commit by the system's shell. */
  command: string;
  /** A command run in each checkout before the migrate command, such as `npm ci`; left out: none. */
  install?: string;
  /** How to reach the throwaway database, which must be empty of tables in the schemas below. */
  settings: Settings;
  /**
   * The schemas the replay compares: the config's list for the database, by exact name. Every
   * snapshot it reads takes them, with bfloo's own namespace beside them (so bfloo's tables are
   * listed as left out), and the emptiness check counts the tables in them alone (as of
   * 2026-11-28).
   */
  schemas: readonly string[];
  /** The database's address as text, which the team's tool is given. It may hold a password. */
  url: string;
  /** The variable the address is passed in; left out: `DATABASE_URL`. */
  urlVariable?: string;
  /** Variables a project needs besides the address, such as placeholders; left out: none. */
  extraEnvironment?: Readonly<Record<string, string>>;
  /**
   * What bfloo's own programs run with, git and docker: the process's shell (docker needs
   * `DOCKER_HOST`, git `GIT_*` and `SSH_AUTH_SOCK`), whole for a review, less the target's
   * variables for a gate (`withoutTarget`). Never what the team's commands start from
   * (`environment`).
   */
  shell: Readonly<Record<string, string | undefined>>;
  /**
   * What the team's commands start from, before the extra variables and the address: a review's
   * whole shell, a gate's small environment (`gateEnvironmentOf`). Its libpq variables (`PG…`)
   * are left out either way, and the extra variables and the address's variable override it.
   */
  environment: Readonly<Record<string, string | undefined>>;
  /** The time each command may run, in milliseconds, before it is stopped. */
  timeLimit: number;
  /**
   * When it aborts (the person interrupted bfloo), the running command is stopped with its
   * children, the replay ends with a problem and its checkouts are removed; left out: never.
   */
  signal?: AbortSignal;
  /**
   * Called as the run at each commit begins, the base's first and the head's after it, so a
   * caller can show which step the replay is on; left out: nobody is told. Not called for a replay
   * that stops before its first run (a database that isn't empty or can't be read).
   */
  onStart?: (at: Side) => void;
  /**
   * Asked at each step's edge (as of 2026-11-28): before the database is first read, and in each
   * commit's run after `onStart`, before its install command, before its migrate command and
   * before the snapshot read after it, and after a base command ended with an exit code, before
   * the caller is asked whether the base holds no migrations yet (`firstMigrations`, as of
   * 2026-12-23). When it answers `true` the replay ends there with the
   * problem `stopped`, never starting the next step; a command already running is not stopped,
   * and its result is not used. Left out: the replay is never stopped this way.
   */
  stop?: () => boolean;
  /**
   * Whether the snapshot read after the base's run also holds the definitions a person is shown
   * where two databases differ (`SnapshotTable.display`, as of 2026-12-10): the gate compares
   * that snapshot with the target's. Left out: no. The head's snapshot never holds them, as it is
   * compared within one database.
   */
  display?: boolean;
  /**
   * Asked only after the install or the migrate command at the base ended with an exit code
   * (never a signal, a time limit or an interrupt), so a run that passes asks nothing (as of
   * 2026-12-23): whether the migrations are a project's first ones, the base holding no migration
   * file and the head at least one. When it answers `true` and the throwaway holds nothing the
   * comparison would see that was not there before anything ran (the failed command made no table
   * in the schemas compared, no enum type, and none of the schemas the config lists; a schema
   * outside the list never counts), the failure is not a problem: the base is taken as an empty
   * database and the head is replayed on it (`Replayed.baseTakenAsEmpty`).
   * Left out: a failure at the base always stops the replay.
   */
  firstMigrations?: () => boolean;
  /**
   * Called once when the base was taken as an empty database (`firstMigrations`), after the
   * base's run ended and before the head's begins (`onStart`), so a caller that shows each step
   * can say the base ran no migrations (as of 2026-12-23); left out: nobody is told.
   */
  onBaseEmpty?: () => void;
}

/** What one commit's run gave: the database's structure after it, and how the command ended. */
export interface ReplayedCommit {
  /** The snapshot read after the command. */
  snapshot: Snapshot;
  /**
   * The exit code the commit's run ended with: `0` for a migrate command that succeeded, as any
   * other is a problem; for a base taken as an empty database (`Replayed.baseTakenAsEmpty`), the
   * code the failed install or migrate command exited with, which is never `0` (as of 2026-12-23).
   */
  exit: number;
  /**
   * The end of the migrate command's output, with the address and password blanked out; for a base
   * taken as an empty database, the end of the failed command's (as of 2026-12-23).
   */
  output: string;
}

/**
 * What the throwaway held before the replay ran anything, which the first read of the replay
 * gives (as of 2026-12-03): the schemas and the enum types, so a judgment can tell what the
 * migrations made from what a database given had already.
 */
export interface Existing {
  /**
   * Every schema the database had, empty ones included, PostgreSQL's own and bfloo's never
   * (`Snapshot.schemas`), in byte order.
   */
  schemas: string[];
  /** The enum types it held in the schemas compared (`Snapshot.enums`), by schema and name. */
  enums: EnumPlace[];
}

/** Where an enum type sits: its schema and its name. */
export interface EnumPlace {
  /** The name of the type's schema. */
  namespace: string;
  /** The type's name. */
  name: string;
}

/**
 * What a replay gave: what the database held before it, and the database after the base's
 * migrations and after the head's.
 */
export interface Replayed {
  /**
   * What the database held before any command ran. A schema or an enum type listed here was not
   * made by the migrations, so it never counts as made (as of 2026-12-03); it matters for a
   * database given in `BFLOO_REPLAY_DATABASE_URL`, which may hold some, while one the Bfloo CLI
   * starts holds `public` alone.
   */
  existed: Existing;
  /**
   * The run at the base commit; for a base taken as an empty database (`baseTakenAsEmpty`), the
   * database as the failed command left it, which holds nothing the comparison would see.
   */
  before: ReplayedCommit;
  /** The run at the head commit, on the same database: only the head's new migrations ran. */
  after: ReplayedCommit;
  /**
   * Whether the base was taken as an empty database (as of 2026-12-23): its install or migrate
   * command ended with an exit code, the caller said the migrations are a project's first ones
   * (`ReplayInput.firstMigrations`) and the command had made no table in the schemas compared, no
   * enum type, and none of the schemas the config lists.
   * Always present; `false` when the base's command passed.
   */
  baseTakenAsEmpty: boolean;
}

/** Which commit a command ran at. */
export type Side = 'base' | 'head';

/** Which command: the install one, or the migrate one. */
export type StepName = 'install' | 'migrate';

/**
 * How a command that did not succeed ended (as of 2026-11-21). `exit` carries the code it exited
 * with, `signal` the signal that ended it (`null` when the system named none), `timed_out` the
 * limit it ran past, in milliseconds, and `interrupted` that the run was aborted
 * (`ReplayInput.signal`) and the command stopped with it.
 */
export type Ended = EndedByExit | EndedBySignal | EndedByTimeLimit | EndedByInterrupt;

/** A command that exited with a code other than 0. */
export interface EndedByExit {
  /** Which ending it is. */
  found: 'exit';
  /** The code it exited with. */
  code: number;
}

/** A command that a signal ended. */
export interface EndedBySignal {
  /** Which ending it is. */
  found: 'signal';
  /** The signal's name, such as `SIGKILL`; `null` when the system named none. */
  signal: string | null;
}

/** A command that ran past its time limit and was stopped. */
export interface EndedByTimeLimit {
  /** Which ending it is. */
  found: 'timed_out';
  /** The limit it ran past, in milliseconds. */
  limit: number;
}

/** A command stopped because the run was interrupted. */
export interface EndedByInterrupt {
  /** Which ending it is. */
  found: 'interrupted';
}

/**
 * Why a replay stopped, as data (as of 2026-11-21): the area has no words of its own, so the
 * caller (`pipeline/replay-problem.ts`) says each in a person's words. `found` tells which.
 *
 * | `found`           | When                                                                        |
 * | ----------------- | --------------------------------------------------------------------------- |
 * | `command`         | A command failed, ran past its time limit, was ended by a signal or stopped |
 * | `not_empty`       | The database holds a table in the schemas compared                          |
 * | `unreadable`      | The database could not be read; `why` is its reason, in words               |
 * | `no_git`          | There is no `git` on the PATH                                               |
 * | `missing`         | A ref names no commit in the repository                                     |
 * | `checkout_failed` | git could not check the commits out; `message` is what it said              |
 * | `stopped`         | The caller's `stop` said so, at a step's edge; it says why itself           |
 */
export type ReplayProblem =
  | CommandProblem
  | NotEmptyProblem
  | UnreadableProblem
  | NoGitProblem
  | MissingProblem
  | CheckoutFailedProblem
  | StoppedProblem;

/** A replay the caller's `stop` ended at a step's edge. */
export interface StoppedProblem {
  /** Which problem it is. */
  found: 'stopped';
}

/** A command that did not succeed. */
export interface CommandProblem {
  /** Which problem it is. */
  found: 'command';
  /** Which command it was. */
  step: StepName;
  /** Which commit it ran at. */
  at: Side;
  /** The commit as the replay was given it: a full hash from the commands. */
  ref: string;
  /** The command line, as given, the address and password blanked out. */
  command: string;
  /** How it ended. */
  ended: Ended;
  /** The end of its output, the address and password blanked out; empty when it printed nothing. */
  output: string;
  /**
   * Set on a head command's problem when the base was taken as an empty database
   * (`Replayed.baseTakenAsEmpty`, as of 2026-12-23) and the head command ended with an exit code,
   * a signal or a time limit: the base's failed command, by step and exit code, so the problem can
   * say that what it made is still in the throwaway database. Left out when the base ran well,
   * for a command of the base and for a head command that was interrupted.
   */
  baseTakenAsEmpty?: BaseFailure;
}

/** The command of the base that failed before the base was taken as an empty database. */
export interface BaseFailure {
  /** Which command it was. */
  step: StepName;
  /** The exit code it ended with, never `0`. */
  code: number;
}

/** A database that holds tables in the schemas compared. */
export interface NotEmptyProblem {
  /** Which problem it is. */
  found: 'not_empty';
  /** The database's name. */
  database: string;
  /** Where its server is, as `host:port`. */
  place: string;
  /**
   * The tables it holds in the schemas compared, the ones left out of every comparison included
   * (a migration tool's and an extension's), ordered by schema and then name; at least one.
   */
  tables: LeftOutPlace[];
}

/** A database that could not be read. */
export interface UnreadableProblem {
  /** Which problem it is. */
  found: 'unreadable';
  /** Its reason as a short phrase, as `@bfloo/database` says it (`Failure.what`). */
  why: Words;
  /**
   * What to do about it, in the connection's own words (`Failure.next`, as of 2026-12-23): a
   * lowercase phrase with no full stop; left out when the connection has none to give.
   */
  next?: Words;
  /**
   * Set when the database gave no answer in time right after the run took its lock through the
   * same address (as of 2026-11-28): a pooler may have no server connection free beside the one
   * the lock holds. Left out for a read that failed for another reason.
   */
  poolMayBeFull?: true;
}

/** A PATH with no `git` on it. */
export interface NoGitProblem {
  /** Which problem it is. */
  found: 'no_git';
}

/** A ref that names no commit. */
export interface MissingProblem {
  /** Which problem it is. */
  found: 'missing';
  /** The ref. */
  ref: string;
}

/** A checkout git could not make. */
export interface CheckoutFailedProblem {
  /** Which problem it is. */
  found: 'checkout_failed';
  /** What git said. */
  message: string;
}
