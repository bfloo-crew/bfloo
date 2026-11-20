// The shape of a replay: what it is given, and what it gives back for the base and the head

import type { Settings } from '@bfloo/database/connection/settings';

import type { Snapshot } from '../snapshot/types.ts';

/** What a replay is given. */
export interface ReplayInput {
  /** The repository's folder. */
  repo: string;
  /** The pull request's base: a ref the repository has. */
  base: string;
  /** The pull request's head: a ref the repository has. */
  head: string;
  /** The team's migrate command, run in a checkout of each commit by the system's shell. */
  command: string;
  /** A command run in each checkout before the migrate command, such as `npm ci`; left out: none. */
  install?: string;
  /** How to reach the throwaway database, which must be empty. */
  settings: Settings;
  /** The database's address as text, which the team's tool is given. It may hold a password. */
  url: string;
  /** The variable the address is passed in; left out: `DATABASE_URL`. */
  urlVariable?: string;
  /** Variables a project needs besides the address, such as placeholders; left out: none. */
  extraEnvironment?: Readonly<Record<string, string>>;
  /**
   * The environment to start from: the person's shell. Its libpq variables (`PG…`) are left out,
   * and the address's variable and the extra ones override it.
   */
  shell: Readonly<Record<string, string | undefined>>;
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
}

/** What one commit's run gave: the database's structure after it, and how the command ended. */
export interface ReplayedCommit {
  /** The snapshot read after the command. */
  snapshot: Snapshot;
  /** The migrate command's exit code: `0`, as any other is a problem. */
  exit: number;
  /** The end of the migrate command's output, with the address and password blanked out. */
  output: string;
}

/** What a replay gave: the database after the base's migrations and after the head's. */
export interface Replayed {
  /** The run at the base commit. */
  before: ReplayedCommit;
  /** The run at the head commit, on the same database: only the head's new migrations ran. */
  after: ReplayedCommit;
}

/** Which commit a command ran at. */
export type Side = 'base' | 'head';

/** Which command: the install one, or the migrate one. */
export type StepName = 'install' | 'migrate';
