// The target of `bfloo gate`: the one database of the environment `--env` names, its settings made
// from the config and the variables it reads, the server checked first, and its structure read in a
// session that can change nothing. Each gives a value or a problem in a person's words, never an
// address or a password

import type { z } from 'zod';

import { readServer, versionProblem, type VersionRange } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { asKey, asVariable, joinedWords, say, type Words } from '@bfloo/words';

import type { Config_Schema } from '../../config/schema/file.ts';
import { variablesIn } from '../../config/schema/values.ts';
import { readSnapshot } from '../../snapshot/read.ts';
import type { Snapshot } from '../../snapshot/types.ts';
import { connectionSettings, unsetVariables } from '../../variables/connection-settings.ts';
import { SUPPORTED_VERSIONS } from '../../variables/constants.ts';
import { readEnvFiles } from '../../variables/env-files.ts';
import { envFilesOf, resolveEnvironment } from '../../variables/resolve.ts';

/**
 * Makes the settings the target is reached with: the environment's only database, its variables
 * resolved as `bfloo ping` resolves them (the shell, then the `.env` files), then its settings.
 * An environment with no database or with several is refused: the gate checks one database.
 *
 * @param config - The project's config.
 * @param root - The project's folder, which `.env` files and certificate files are found from.
 * @param environment - The environment's name: one of `config.environments`.
 * @param shell - The process's environment.
 * @returns The settings, and the names of the variables they were resolved from (what the
 * replay's environment must not hold: the gate takes them out of the shell it gives the replay);
 * or why the target can't be reached from here.
 */
export function targetSettingsOf(
  config: z.infer<typeof Config_Schema>,
  root: string,
  environment: string,
  shell: Readonly<Record<string, string | undefined>>
): { settings: Settings; variables: string[] } | { problem: Words } {
  // 1. The environment's databases: exactly one is the target
  const connections = Object.entries(config.environments[environment]?.connections ?? {});
  const [only, ...others] = connections;
  if (only === undefined || others.length > 0) {
    const names = connections.map(([name]) => asKey(name));
    return {
      problem:
        only === undefined
          ? say`The environment '${asKey(environment)}' lists no database.`
          : say`The environment '${asKey(environment)}' lists ${String(connections.length)} databases (${joinedWords(names)}): the gate checks one database per run.`
    };
  }
  const [database, connection] = only;

  // 2. The variables it reads, as `bfloo ping` finds them, each with a value or not set
  const files = readEnvFiles(root, envFilesOf(config, environment));
  const resolved = resolveEnvironment(config, environment, shell, files);
  const found = new Map(
    resolved.variables.flatMap(({ name, found: value }) =>
      value === undefined ? [] : [[name, value.value] as const]
    )
  );
  const [unset] = unsetVariables(connection, found);
  if (unset !== undefined) {
    return {
      problem: say`${asVariable(unset)} isn't set, which the connection '${asKey(database)}' of the environment '${asKey(environment)}' reads.`
    };
  }

  // 3. Its settings; a refusal of unchecked TLS is said as it is for `bfloo ping`, the fix (the
  // key that allows it) on lines of its own below the problem
  const made = connectionSettings(connection, found, root);
  if ('problem' in made) {
    const fixLines = (made.fix ?? []).map((line) => `\n  ${line}`);
    return { problem: [...made.problem, ...fixLines] };
  }
  return { settings: made.settings, variables: [...new Set(variablesIn(connection))] };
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
 * @returns `checked` when it can be reached and runs a supported PostgreSQL; or why not.
 */
export async function checkTarget(
  settings: Settings,
  supported: VersionRange = SUPPORTED_VERSIONS
): Promise<{ checked: true } | { problem: Words }> {
  // 1. The server, reached read-only and asked what it is
  const server = await readServer(settings);
  if ('problem' in server) {
    return server;
  }

  // 2. It must run the PostgreSQL bfloo works with
  const unsupported = versionProblem(server.server, settings, supported);
  return unsupported === undefined ? { checked: true } : { problem: [unsupported] };
}

/**
 * Reads the target's structure, in a transaction that changes nothing (`readOnly`), the
 * connection ended either way. The server was checked before ({@link checkTarget}).
 *
 * @param settings - How the target is reached ({@link targetSettingsOf}).
 * @returns The snapshot; or why it couldn't be read.
 */
export function readTarget(
  settings: Settings
): Promise<{ snapshot: Snapshot } | { problem: Words }> {
  return readSnapshot(settings);
}
