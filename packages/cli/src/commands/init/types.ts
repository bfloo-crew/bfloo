// The types `bfloo init`'s files share: what it plans to write and why, which its questions,
// its run and its report all read

import type { z } from 'zod';

import type { Words } from '@bfloo/words';

import type { Config_ConnectionSchema } from '../../config/schema/connection.ts';
import type { NoRepository } from '../../project/gitignore.ts';
import type { FallbackFile, PassedOver, UnreadableFile } from '../../variables/guess.ts';

/** A connection by the variables it reads and the `.env` files that set them. */
export interface Found {
  /** The variables it reads, in the order the config writes them. */
  variables: string[];
  /** The `.env` files that set them, as listed; none when the shell does. */
  files: string[];
}

/** A `.env` file above the project that sets an address, for a hint. */
export interface Elsewhere {
  /** The file, from the project's folder, as a config would list it: `../../.env`. */
  file: string;
  /** The variables it sets an address with. */
  variables: string[];
}

/**
 * What git says, and init does, of one `.env` file the config lists.
 *
 * | Status    | When                                                                       |
 * | --------- | -------------------------------------------------------------------------- |
 * | `ignored` | A `.gitignore` in the repository keeps it out already                      |
 * | `tracked` | git tracks it, so ignoring it would change nothing: left alone             |
 * | `add`     | Nothing keeps it out everywhere: its line is to be added, but in a dry run |
 * | `added`   | Its line was added, and git keeps it out now                               |
 * | `left`    | Nothing keeps it out, and `--no-gitignore` leaves `.gitignore` alone       |
 * | `failed`  | Its line couldn't be added, or git still doesn't keep it out after         |
 */
export interface FileGit {
  /** The file, from the project's folder. */
  file: string;
  /** What git says, and init does, of it. */
  status: 'ignored' | 'tracked' | 'add' | 'added' | 'left' | 'failed';
  /** Why it failed, when it did. */
  message?: Words;
}

/**
 * What git says of the project, and init does with its `.gitignore`, by `found`: no git, outside
 * a repository, or git that couldn't answer (`NoRepository`); or in a repository, each listed
 * `.env` file's status.
 */
export type GitPlan =
  | NoRepository
  | {
      /** The project is in a git repository. */
      found: 'repository';
      /** Each `.env` file the config lists, in its order. */
      files: FileGit[];
      /** Whether the `.gitignore` was made, as there was none. */
      created: boolean;
      /** The rule that keeps `bfloo/config.yaml` itself out of git, if one does. */
      configIgnoredBy?: string;
    };

/** What `bfloo init` plans to write, why, and what it found on the way. */
export interface Plan {
  /** The project's folder, absolute. */
  root: string;
  /** The project's folder as shown, from where bfloo runs: `.` when it runs there. */
  where: string;
  /** The config's path as shown, from where bfloo runs. */
  config: string;
  /** The database's name. */
  database: string;
  /** The schemas the database compares: at least one, each checked by the config's rules. */
  schemas: string[];
  /**
   * Whether the person was asked which schemas to compare. When not (`--yes`, `--json` or no
   * terminal), `schemas` is `SUGGESTED_SCHEMAS`, a starting point to check: init never connects,
   * so it never read them from the database.
   */
  schemasAsked: boolean;
  /** The environment's name. */
  environment: string;
  /** How the environment reaches the database, as the config writes it. */
  connection: z.infer<typeof Config_ConnectionSchema>;
  /** Where the connection was found: `.env` files, the shell, or nowhere, a variable to set. */
  source: 'files' | 'shell' | 'none';
  /** Its variables, and the `.env` files the config lists. */
  found: Found;
  /** The others found holding the same address, folded into it. */
  alsoSet: Found[];
  /** The others found holding another address, not used, when none was asked for. */
  alternatives: Found[];
  /** The whole addresses passed over, as they aren't PostgreSQL's. */
  passedOver: PassedOver[];
  /** The `.env` files looked in that can't be read. */
  unreadable: UnreadableFile[];
  /** The `.env` files above the project that set an address, when it found none of its own. */
  elsewhere: Elsewhere[];
  /** Why `.env` was passed over for `.env.local`, when no address was found; left out otherwise. */
  envPassedOver?: FallbackFile['envPassedOver'];
  /** Whether `--no-gitignore` leaves the `.gitignore` alone. */
  leaveGitignore: boolean;
  /** What git says, and init does with the `.gitignore`. */
  git: GitPlan;
}
