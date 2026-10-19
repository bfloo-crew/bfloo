// `bfloo check`: whether each database the config lists can be reached, safely, as it says, and
// on a server bfloo works with. The reading and connecting are done here, around the pure report
// (`renderCheck`)

import { readServer, versionProblem } from '../../connection/session.ts';
import { connectionSettings, unsetVariables } from '../../connection/settings.ts';
import { unverified } from '../../connection/tls.ts';
import { json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { formatOf, JSON_OPTION } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { unknownTarget } from '../../program/unknown-target.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { loadConfig } from '../../project/load.ts';
import { targetsOf } from '../../project/targets.ts';
import { readEnvFiles } from '../../variables/env-files.ts';
import { envFilesOf, resolveEnvironment } from '../../variables/resolve.ts';
import {
  type Checked,
  type CheckedEnvironment,
  checkJson,
  outcomeOf,
  renderCheck
} from './report.ts';

// One database checked: its variables, its settings, then the server, which must run the
// PostgreSQL bfloo works with
async function checkOne(
  database: string,
  connection: Parameters<typeof connectionSettings>[0],
  values: ReadonlyMap<string, string>,
  root: string
): Promise<Checked> {
  // 1. Every variable it reads, with a value here, or it isn't set up here
  const unset = unsetVariables(connection, values);
  if (unset.length > 0) {
    return { database, status: 'not_set_up', variables: unset };
  }

  // 2. Its settings, a refusal of unchecked TLS told apart from the others
  const made = connectionSettings(connection, values, root);
  if ('problem' in made) {
    return {
      database,
      status: 'failed',
      kind: made.unverified === true ? 'weak_tls' : 'settings',
      message: made.problem,
      ...(made.fix === undefined ? {} : { fix: made.fix })
    };
  }
  const { settings } = made;

  // 3. What the server says of itself, read in a session that changes nothing
  const read = await readServer(settings);
  if ('problem' in read) {
    return { database, status: 'failed', kind: 'connection', message: read.problem };
  }
  const { server } = read;

  // 4. A server running another PostgreSQL is refused
  const unsupported = versionProblem(server, settings);
  if (unsupported !== undefined) {
    return { database, status: 'failed', kind: 'unsupported_version', message: unsupported };
  }

  // 5. Reachable, and how, never the password
  return {
    database,
    status: 'reachable',
    reached: {
      host: settings.host,
      port: settings.port,
      database: settings.database,
      user: settings.user,
      tls: settings.tls,
      unverified: unverified(settings.tls, settings.host),
      channelBinding: settings.channelBinding
    },
    server
  };
}

// `CHECK`'s run: each database covered checked at once, as a report, and the code the run ends
// with
async function run(values: OptionValues, { cwd, shell }: Context): Promise<Outcome> {
  // 1. The project's config, or the outcome saying why there is none, in the form asked for
  const format = formatOf(values);
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd, format);
  }
  const { config, root } = loaded;

  // 2. The databases to check: every one, or those `--env` and `--db` name, if the config has them
  const environment = typeof values.env === 'string' ? values.env : undefined;
  const database = typeof values.db === 'string' ? values.db : undefined;
  const chosen = targetsOf(config, {
    ...(environment === undefined ? {} : { environment }),
    ...(database === undefined ? {} : { database })
  });
  if ('problem' in chosen) {
    return unknownTarget(chosen, format);
  }

  // 3. The `.env` files the covered environments read, each read once
  const files = readEnvFiles(root, [
    ...new Set(chosen.targets.flatMap(({ environment: name }) => envFilesOf(config, name)))
  ]);

  // 4. Every database covered, checked at once, and reported in the config's order
  const environments: CheckedEnvironment[] = await Promise.all(
    chosen.targets.map(async ({ environment: name, databases }) => {
      // 4a. The environment's variables that have a value here, by name
      const resolved = resolveEnvironment(config, name, shell, files);
      const found = new Map(
        resolved.variables.flatMap(({ name: variable, found: value }) =>
          value === undefined ? [] : [[variable, value.value] as const]
        )
      );

      // 4b. Each database covered in it, checked with those values
      const connections = config.environments[name]?.connections ?? {};
      return {
        name,
        connections: await Promise.all(
          databases.flatMap((db) => {
            const connection = connections[db];
            return connection === undefined ? [] : [checkOne(db, connection, found, root)];
          })
        )
      };
    })
  );

  // 5. The report or its JSON, and the exit code: a failure fails the run, and so does a database
  // not set up when `--env` named its environment, or nothing checked at all
  const strict = environment !== undefined;
  const { checked, failed } = outcomeOf(environments, strict);
  return {
    exitCode: failed > 0 || checked === 0 ? 1 : 0,
    stdout: format === 'json' ? json(checkJson(environments)) : renderCheck(environments, strict),
    stderr: []
  };
}

/**
 * `bfloo check`: whether each database the config lists can be reached, safely, as it says. Each
 * one covered (every one, or those `--env` and `--db` name) is checked at once: its variables, its
 * settings (TLS that leaves another machine's server unchecked refused unless the connection
 * allows it), the connection, and one transaction that changes nothing, which reads the server's
 * version, the role, whether it is a superuser, and the TLS in use. A server running another
 * PostgreSQL than the one bfloo works with fails (`versionProblem`).
 *
 * Exit code 0 when every database checked is reachable; 1 when one failed, when `--env` names an
 * environment with a database not set up here, when nothing could be checked, or when no project
 * is here, or its config can't be read or has problems; 2 when `--env` or `--db` names something
 * the config doesn't have.
 *
 * `--json` gives the same report as one line of JSON on stdout ({@link checkJson}), with the same
 * exit codes: a database that failed is its own `problem` in it (`JsonCheckProblem`); no project,
 * a config that can't be read or has problems, or an `--env` or `--db` the config lacks, is a
 * `--json` problem (`JsonProblem`) instead.
 */
export const CHECK: Command = {
  summary: 'Check that each database the config lists can be reached, safely',
  options: {
    env: {
      type: 'string',
      value: 'name',
      description: 'Only this environment; a database not set up here fails the run'
    },
    db: {
      type: 'string',
      value: 'name',
      description: 'Only this database, in every environment that lists it'
    },
    json: JSON_OPTION
  },
  run
};
