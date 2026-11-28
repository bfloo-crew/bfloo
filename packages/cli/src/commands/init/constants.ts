// The settings of `bfloo init`: the names a first config's database and environment get, the
// schemas it lists, the address a person is shown to fill in, and the commands to run next

/**
 * The database's name when `--db` gives none and the project's folder's name leaves nothing a name
 * can be made of (`databaseNamedAfter`).
 */
export const FALLBACK_DATABASE = 'app';

/**
 * The schemas a first config lists: offered as the default of the question, and written when the
 * person isn't asked. A starting point, never read from the database (init never connects).
 */
export const SUGGESTED_SCHEMAS: readonly string[] = ['public'];

/** The environment's name when `--env` gives none, nor the person. */
export const DEFAULT_ENVIRONMENT = 'local';

/**
 * The address shown for a person to fill in when no variable sets one: the role, password and
 * database words saying what goes there, the host and port a local PostgreSQL's, nothing real.
 */
export const PLACEHOLDER_ADDRESS = 'postgres://user:password@localhost:5432/database';

/** The commands to run once the config is written, each with what it does, in order. */
export const NEXT_COMMANDS = [
  { command: 'bfloo env', does: 'where each variable comes from' },
  { command: 'bfloo ping', does: 'connect, read-only, and check it' }
] as const;
