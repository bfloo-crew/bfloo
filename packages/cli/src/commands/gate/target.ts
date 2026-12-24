// The target of `bfloo gate`: the one database of the environment `--env` names, its settings made
// from the config and the variables it reads, the server checked first, and its structure read in a
// session that can change nothing. Each gives a value or a problem (`RunProblem`), never an
// address with its user or a password: the place of a server is its host and port alone

import type { z } from 'zod';

import type { Failure } from '@bfloo/database/connection/explain';
import {
  majorOf,
  readServer,
  versionProblem,
  type VersionRange
} from '@bfloo/database/connection/session';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import {
  asCommand,
  asName,
  asVariable,
  joinedWords,
  say,
  sentence,
  type Words
} from '@bfloo/words';

import type { Config_Schema } from '../../config/schema/file.ts';
import { variablesIn } from '../../config/schema/values.ts';
import { DATABASE_VARIABLE } from '../../pipeline/constants.ts';
import { postgresMajorOf } from '../../pipeline/expected-major.ts';
import type { PostgresMajor, RunProblem } from '../../pipeline/types.ts';
import { fileOrigin } from '../../project/file-origin.ts';
import { BFLOO_NAMESPACE } from '../../snapshot/constants.ts';
import { readSnapshot } from '../../snapshot/read.ts';
import type { Snapshot } from '../../snapshot/types.ts';
import { connectionSettings, unsetVariables } from '../../variables/connection-settings.ts';
import { SUPPORTED_VERSIONS } from '../../variables/constants.ts';
import { readEnvFiles } from '../../variables/env-files.ts';
import { envFilesOf, resolveEnvironment } from '../../variables/resolve.ts';
import { versionRangeWords } from '../../variables/version-range.ts';
import { withoutTarget } from './environment.ts';

// What to do about a target that can't be reached or read: the two commands that check the
// connection and show where its variables come from
function checkConnection(environment: string): Words {
  return say`${asCommand(`bfloo ping --env ${environment}`)} checks the connection; ${asCommand(`bfloo env --env ${environment}`)} shows where its variables come from.`;
}

/**
 * The problem of a target that could not be reached or read once its settings were made: the
 * server was asked and did not answer as bfloo needs, or its structure could not be read.
 *
 * @param doing - What failed: `reached` for the check made first, `read` for its structure.
 * @param environment - The environment's name.
 * @param database - The connection's name.
 * @param settings - How the target is reached; only its host and port are shown.
 * @param failure - What `@bfloo/database` says of it ({@link Failure}): its `what` is the `why`
 * field; its `next`, when it has one, is the block's next step, with a full stop.
 * @returns The problem: `production could not be reached` with the database, its address
 * (`host:port`, never a user or a password) and why, and what to do: the failure's, else the two
 * commands that check the connection and show where its variables come from.
 */
export function targetProblem(
  doing: 'reached' | 'read',
  environment: string,
  database: string,
  settings: Settings,
  failure: Failure
): RunProblem {
  return {
    what: say`${asName(environment)} could not be ${doing}`,
    fields: [
      { label: 'database', value: [asName(database)] },
      { label: 'address', value: [placeOf(settings)] },
      { label: 'why', value: failure.what }
    ],
    next: failure.next === undefined ? checkConnection(environment) : sentence([failure.next, '.'])
  };
}

/**
 * The problem of a target that answered but runs a PostgreSQL bfloo does not work with, which is
 * not a target that could not be reached: its fix is another database, not its connection.
 *
 * @param environment - The environment's name.
 * @param database - The connection's name.
 * @param settings - How the target is reached; only its host and port are shown.
 * @param why - What `@bfloo/database` says of the version (`versionProblem`).
 * @param supported - The versions bfloo works with; the ones it does when left out.
 * @returns The problem: `production runs a PostgreSQL version bfloo does not support` with the
 * database, its address (`host:port`, never a user or a password) and why, and to use a database
 * on a supported version.
 */
export function unsupportedVersionProblem(
  environment: string,
  database: string,
  settings: Settings,
  why: Words,
  supported: VersionRange = SUPPORTED_VERSIONS
): RunProblem {
  // The versions as a person reads them: `16`, or `15 to 18` for a range
  const works = versionRangeWords(supported);
  return {
    what: say`${asName(environment)} runs a PostgreSQL version bfloo does not support`,
    fields: [
      { label: 'database', value: [asName(database)] },
      { label: 'address', value: [placeOf(settings)] },
      { label: 'why', value: why }
    ],
    next: say`use a database on PostgreSQL ${works}, the versions the gate works with.`
  };
}

/**
 * The problem of a throwaway database that is the target: the replay runs migrations, so it must
 * be another database.
 *
 * @param environment - The environment's name.
 * @param database - The connection's name.
 * @returns The problem, naming the variable and the target, never its address.
 */
export function throwawayIsTarget(environment: string, database: string): RunProblem {
  return {
    what: say`the throwaway database is the target`,
    fields: [
      { label: 'variable', value: [asVariable(DATABASE_VARIABLE)] },
      { label: 'target', value: say`${asName(database)} of ${asName(environment)}` }
    ],
    next: say`the replay runs migrations: set ${asVariable(DATABASE_VARIABLE)} to a separate empty PostgreSQL database.`
  };
}

/**
 * Makes the settings the target is reached with: the environment's only database, its variables
 * resolved as `bfloo ping` resolves them (the shell, then the `.env` files), then its settings.
 * An environment with no database or with several is refused: the gate checks one database.
 *
 * @param config - The project's config.
 * @param root - The project's folder, which `.env` files and certificate files are found from.
 * @param environment - The environment's name: one of `config.environments`.
 * @param shell - The process's environment.
 * @returns The settings, the database's name in the config, and the names of the variables they
 * were resolved from (what the replay's environment must not hold: the gate takes them out of the
 * shell it gives the replay); or why the target can't be reached from here, as a problem.
 */
export function targetSettingsOf(
  config: z.infer<typeof Config_Schema>,
  root: string,
  environment: string,
  shell: Readonly<Record<string, string | undefined>>
): { settings: Settings; database: string; variables: string[] } | { problem: RunProblem } {
  // 1. The environment's databases: exactly one is the target
  const connections = Object.entries(config.environments[environment]?.connections ?? {});
  const [only, ...others] = connections;
  if (only === undefined) {
    return {
      problem: {
        what: say`the environment ${asName(environment)} lists no database`,
        next: say`list the database the gate checks for the environment in the config.`
      }
    };
  }
  if (others.length > 0) {
    return {
      problem: {
        what: say`the environment ${asName(environment)} lists ${String(connections.length)} databases`,
        fields: [
          { label: 'databases', value: joinedWords(connections.map(([name]) => asName(name))) }
        ],
        next: say`the gate checks one database per run: list one for the environment, or choose another environment with ${asCommand('--env')}.`
      }
    };
  }
  const [database, connection] = only;

  // 2. The variables it reads, as `bfloo ping` finds them, each with a value or not set
  const files = readEnvFiles(root, envFilesOf(config, environment));
  const resolved = resolveEnvironment(config, environment, shell, files);
  const found = new Map(
    resolved.variables.flatMap(({ name, found: value }) =>
      value === undefined ? [] : [[name, value] as const]
    )
  );
  const [unset] = unsetVariables(connection, found);
  if (unset !== undefined) {
    return {
      problem: {
        what: say`${asName(environment)} could not be reached`,
        fields: [
          { label: 'database', value: [asName(database)] },
          { label: 'variable', value: say`${asVariable(unset)} (not set)` }
        ],
        next: say`set ${asVariable(unset)} in the shell or a file the environment reads.`
      }
    };
  }

  // 3. Its settings; a value that would go to a host only the project names is said with where
  // both come from, and a refusal of unchecked TLS as it is for `bfloo ping`, the fix (the key
  // that allows it) as what to write in the config. git, asked whose a file is, runs without the
  // variables the connection reads
  const variables = [...new Set(variablesIn(connection))];
  const programShell = withoutTarget(shell, variables);
  const made = connectionSettings(connection, found, {
    root,
    files: resolved.files,
    originOf: (file) => fileOrigin(root, file, programShell)
  });
  if ('problem' in made && made.fields !== undefined) {
    return {
      problem: {
        what: made.problem,
        fields: [{ label: 'database', value: [asName(database)] }, ...made.fields],
        next: made.next === undefined ? checkConnection(environment) : sentence([made.next, '.'])
      }
    };
  }
  if ('problem' in made) {
    const fix = made.fix ?? [];
    return {
      problem: {
        what: say`${asName(environment)} could not be reached`,
        fields: [
          { label: 'database', value: [asName(database)] },
          { label: 'why', value: made.problem }
        ],
        // The fix is text to copy, drawn by the error block as `bfloo ping` draws it (`fixLines`),
        // not marked as keys
        ...(fix.length === 0 ? {} : { fix }),
        next:
          fix.length === 0
            ? checkConnection(environment)
            : say`add it to the connection ${asName(database)} in the config, if you accept a connection that checks nothing on the server.`
      }
    };
  }
  return { settings: made.settings, database, variables };
}

/**
 * Checks the target first, before anything slow runs: connects to it, as `bfloo ping` does, and
 * asks the server what it is, which must be the PostgreSQL bfloo works with. A target that can't
 * be reached, refuses the password or runs another PostgreSQL is told here, not after the replay.
 * The connection is ended whatever the answer; the structure is read later (`readTarget`).
 *
 * @param settings - How the target is reached ({@link targetSettingsOf}).
 * @param supported - The PostgreSQL versions the target may run; the ones bfloo works with when
 * left out (a spec gives others, as the run has one server only).
 * @returns `checked` when it can be reached and runs a supported PostgreSQL, with that `major`: the
 * one the replay runs on (as of 2026-11-25), and the target database's `encoding`
 * (`server_encoding`, read with the version in the same query), which the replay's database must
 * be in (as of 2026-12-11); or why not, with `unsupported: true` when it answered and runs another
 * version (so it is not said as a target that could not be reached).
 * @throws {Error} When `supported` holds a major bfloo has no image for (`POSTGRES_IMAGES`): a bug
 * of the range, which `SUPPORTED_VERSIONS` keeps inside the four.
 */
export async function checkTarget(
  settings: Settings,
  supported: VersionRange = SUPPORTED_VERSIONS
): Promise<
  | { checked: true; major: PostgresMajor; encoding: string }
  | { problem: Failure; unsupported?: true }
> {
  // 1. The server, reached read-only and asked what it is
  const server = await readServer(settings);
  if ('problem' in server) {
    return server;
  }

  // 2. It must run the PostgreSQL bfloo works with
  const unsupported = versionProblem(server.server, settings, supported);
  if (unsupported !== undefined) {
    return { problem: { what: [unsupported] }, unsupported: true };
  }

  // 3. Its major, which the replay runs on: a range wider than the majors bfloo has an image for
  // is a bug of the range, not a person's mistake
  const major = postgresMajorOf(majorOf(server.server));
  if (major === undefined) {
    throw new Error(
      `The supported versions hold PostgreSQL ${majorOf(server.server)}, which has no image.`
    );
  }
  return { checked: true, major, encoding: server.server.encoding };
}

/**
 * Reads the target's structure, in a transaction that changes nothing (`readOnly`), the
 * connection ended either way. The server was checked before ({@link checkTarget}).
 *
 * It reads the schemas the config lists for the target's database, and bfloo's own namespace
 * beside them, so bfloo's tables are listed as left out; a schema of the platform the target runs
 * on (Supabase's `auth`, say) is not read, so it is never drift (as of 2026-11-28).
 *
 * @param settings - How the target is reached ({@link targetSettingsOf}).
 * @param schemas - The schemas the config lists for the target's database.
 * @returns The snapshot; or why it couldn't be read.
 */
export function readTarget(
  settings: Settings,
  schemas: readonly string[]
): Promise<{ snapshot: Snapshot } | { problem: Failure }> {
  // The definitions a person is shown where two databases differ are read too (`display`), as the
  // gate compares this snapshot with the replay's
  return readSnapshot(settings, [...schemas, BFLOO_NAMESPACE], { display: true });
}
