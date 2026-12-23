// The settings of the pipeline `bfloo review` and `bfloo gate` share: where the throwaway
// database's address is read from, the defaults of the options left out, the time limit's bounds,
// the throwaway PostgreSQL bfloo starts with Docker when no address is given, how many lines
// of a tool's output an error shows, under which heading, and the page a migrate command's job is
// told on

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { MS_PER_MINUTE } from '../replay/constants.ts';
import { VERSION } from '../version/version.ts';
import type { PostgresMajor } from './types.ts';

/**
 * The variable that holds the throwaway database's address. It is a variable, never an option: an
 * option shows in the list of processes, with its password.
 */
export const DATABASE_VARIABLE = 'BFLOO_REPLAY_DATABASE_URL';

/** The pull request's head when `--head` is left out. */
export const DEFAULT_HEAD = 'HEAD';

/** The minutes each command may run when `--time-limit` is left out. */
export const DEFAULT_TIME_LIMIT_MINUTES = 10;

/**
 * The most minutes `--time-limit` takes: what fits in the 2^31 - 1 milliseconds a timer holds (as
 * of 2026-11-12), which is 35791. Above it a timer fires at once, and the command would be stopped
 * as it started.
 */
export const MAX_TIME_LIMIT_MINUTES = Math.floor((2 ** 31 - 1) / MS_PER_MINUTE);

/**
 * The images of the throwaway PostgreSQL bfloo starts with Docker when `--engine-image` is left
 * out, one for each major it replays on (as of 2026-11-25): PostgreSQL 15 to 18 on Alpine, each
 * pinned by digest. A record, so that reading one needs no check for a missing major. A spec holds
 * the four equal, digest for digest, to the test harness's Dockerfile, so the image the tests run
 * on is the image users get. A team whose migrations need extensions names an image that has
 * them.
 */
export const POSTGRES_IMAGES: Record<PostgresMajor, string> = {
  15: 'postgres:15-alpine@sha256:e18480a22d6e48f4d816a6696769b1ec09ac73a824c5649e49c7d8b684913f3d',
  16: 'postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d',
  17: 'postgres:17-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73',
  18: 'postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71'
};

/**
 * The major a replay runs on when nothing names one (as of 2026-11-25): 16, which a `review`
 * replays on when it has neither `--engine-version`, a config key nor a database given to say
 * otherwise (`chooseReviewMajor`); a `gate` replays on its database's own major.
 */
export const DEFAULT_POSTGRES_MAJOR: PostgresMajor = 16;

/**
 * Where a migrate command's job is told: the manual's `migrate-command.md` at the tag of this
 * build's own release, or on `main` for a development build (as of 2026-12-07, `manualPage` of
 * `VERSION`), which a run that made no tables links to.
 */
export const MIGRATE_COMMAND_DOCS = manualPage(VERSION, MANUAL_PAGES.migrateCommand);

/** The words before that link in the error of a migrate command that made no tables. */
export const MIGRATE_COMMAND_SEE = 'See what a migrate command must do:';

/**
 * Where the manual tells what to write when the base has no migrations yet (as of 2026-12-04): the
 * section of `migrate-command.md` that the error of a command that failed at a base with none
 * links to, at the same ref as `MIGRATE_COMMAND_DOCS` (as of 2026-12-07).
 */
export const FIRST_MIGRATIONS_DOCS = manualPage(
  VERSION,
  MANUAL_PAGES.migrateCommand,
  'when-the-base-has-no-migrations-yet'
);

/** The words before that link in that error. */
export const FIRST_MIGRATIONS_SEE = 'See what to do when the base has no migrations yet:';

/**
 * The words that make a folder's files migration files when the folder's name holds one, in lower
 * case (as of 2026-12-04): `migrations`, `migrate`, `drizzle`, `alembic` and Liquibase's
 * `changelog`.
 */
export const MIGRATION_FOLDER_WORDS: readonly string[] = [
  'migrat',
  'drizzle',
  'alembic',
  'changelog'
];

/** What a file's name ends with to be a migration file wherever it is, in lower case. */
export const MIGRATION_FILE_ENDING = '.sql';

/**
 * The name of the file a Python package holds to be one, in lower case: Django and Alembic keep
 * it in their migrations folder, and it is no migration.
 */
export const PYTHON_PACKAGE_MARKER = '__init__.py';

/**
 * How the name of a migration that runs once starts, in lower case (as of 2026-12-23): a number,
 * after a `v` in Flyway's. A file with no number (`schema.sql`, `seeds.rb`, Flyway's `R__view.sql`)
 * is one that a tool writes again, or runs again, as it changes.
 */
export const NUMBERED_NAME = /^v?\d/;

/**
 * The name of the file whose folder holds the number, in lower case (as of 2026-12-23), as Prisma
 * writes it: `20260105120000_init/migration.sql`.
 */
export const MIGRATION_IN_FOLDER = 'migration.sql';

/**
 * What the name of a numbered file ends with when no database remembers it, in lower case (as of
 * 2026-12-23): Drizzle's snapshots (`0000_snapshot.json`), and the way back of a migration
 * (`000001_init.down.sql`), which a deploy never runs.
 */
export const NOT_RUN_ENDINGS: readonly string[] = ['.json', '.down.sql'];

/**
 * The label every container bfloo starts carries, its value the place the run is in and its
 * process's id, `<place>/<id>` (`throwawayLabelOf`): a later run in that place removes the
 * containers whose process is gone. Until 0.2.0 the value was the id alone, which no run judges any
 * more (as of 2026-12-23). The manual's command that removes the containers by hand names this key.
 */
export const THROWAWAY_LABEL = 'bfloo.throwaway';

/**
 * The second label of a container bfloo starts (as of 2026-12-23), its value the latest moment its
 * run can still be going, as `2026-12-24T10:00:00.000Z`: after it, any run removes the container.
 */
export const UNTIL_LABEL = 'bfloo.until';

/** The port PostgreSQL listens on inside its container. */
export const CONTAINER_PORT = 5432;

/**
 * The milliseconds `docker run` may take: pulling the image the first time can take minutes, and
 * a slow network more.
 */
export const START_TIME_LIMIT = 5 * MS_PER_MINUTE;

/** The milliseconds the quick docker commands (list, port, remove) may take each. */
export const QUICK_TIME_LIMIT = 30_000;

/**
 * The milliseconds Docker may take to name the port it picked, which it can do a moment late. As of
 * 2026-11-21 it named the port 26 ms after `docker run` returned at the most with eight containers
 * started at once, and 59 ms with 24 busy processes on 12 cores as well, so 5 s is about 85 times
 * the worst seen.
 */
export const PORT_TIME_LIMIT = 5000;

/** The milliseconds between two asks of Docker for the port it picked. */
export const PORT_RETRY = 20;

/** The milliseconds the server may take to answer once its container runs. */
export const READY_TIME_LIMIT = 60_000;

/** The milliseconds between two tries to reach the server. */
export const READY_RETRY = 100;

/** The name of the database an image makes and the throwaway is first reached on, `postgres`. */
export const IMAGE_DATABASE = 'postgres';

/**
 * The name of the database bfloo makes in a throwaway it started when the encoding its image's
 * database is in is not the target's (`replayDatabaseOf`, as of 2026-12-11), which the replay, the
 * migrate command and the snapshots are given in place of {@link IMAGE_DATABASE}.
 */
export const REPLAY_DATABASE = 'bfloo_replay';

/**
 * The file git keeps a repository's submodules in, at the root of a commit (as of 2026-11-23): a
 * commit that holds it has submodules, which the replay's worktrees do not check out.
 */
export const SUBMODULES_FILE = '.gitmodules';

/**
 * The key of the advisory lock a run takes on a throwaway database it was given (as of
 * 2026-11-23), so that two runs of bfloo on one address do not replay on it at once. PostgreSQL
 * takes one number for a lock's key; this is `bflo` as four bytes, `0x62666c6f`. A lock is
 * per database, so it never meets a lock another program takes in another one.
 */
export const REPLAY_LOCK_KEY = 0x62_66_6c_6f;

/**
 * How a transaction pooler's address is recognised (`poolerOf`, as of 2026-11-28): Neon's pooled
 * hosts are `*.neon.tech` whose first label ends with `-pooler`; Supabase's transaction pooler is
 * `*.pooler.supabase.com` on port 6543 (its session pooler, on 5432, keeps a session and is no
 * transaction pooler). Read from the two services' documentation, not run live.
 */
export const POOLER_ADDRESSES = {
  neon: { suffix: '.neon.tech', label: '-pooler' },
  supabase: { suffix: '.pooler.supabase.com', port: 6543 }
} as const;

/**
 * The query string the address of a database bfloo started ends with (as of 2026-12-03): the
 * container does no TLS, and a migrate tool whose driver asks for TLS when the address says
 * nothing (lib/pq, under dbmate and golang-migrate) can only connect when told. The manual
 * promises this exact form (`migrate-command.md`), so a team can cut it off.
 */
export const STARTED_ADDRESS_QUERY = '?sslmode=disable';

/** The bytes of random in the generated password, written as twice as many hex digits. */
export const PASSWORD_BYTES = 24;

/**
 * The most lines of a failed command's output an error shows (as of 2026-11-21): the last ones,
 * the earlier ones counted. What Docker said is cut by `DOCKER_LINES_SHOWN`.
 */
export const LINES_SHOWN = 20;

/**
 * The most lines of what Docker said a problem shows (as of 2026-11-21): the last ones, which is
 * where Docker says why it failed. The end of a failed migrate command's output is shown by
 * `LINES_SHOWN`.
 */
export const DOCKER_LINES_SHOWN = 10;

/** The heading over the end of a failed command's output in an error. */
export const COMMAND_OUTPUT_HEADING = 'The end of its output';

/** The heading over the end of what Docker said in an error. */
export const DOCKER_OUTPUT_HEADING = 'The end of what Docker said';
