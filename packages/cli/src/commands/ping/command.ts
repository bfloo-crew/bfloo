// `bfloo ping`: whether each database the config lists can be reached, safely, as it says, and
// on a server bfloo works with. The reading and connecting are done here, around the pure report
// (`renderPing`)

import { WRONG_PASSWORD } from '@bfloo/database/connection/constants';
import { readServer, versionProblem } from '@bfloo/database/connection/session';
import { unverified } from '@bfloo/database/connection/tls';
import { asCommand, asVariable, plain, say } from '@bfloo/words';

import { json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { formatOf, JSON_OPTION } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { unknownTarget } from '../../program/unknown-target.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { fileOrigin } from '../../project/file-origin.ts';
import { loadConfig } from '../../project/load.ts';
import { targetsOf } from '../../project/targets.ts';
import {
  type ConnectionProject,
  connectionSettings,
  passwordVariable,
  unsetVariables
} from '../../variables/connection-settings.ts';
import { SUPPORTED_VERSIONS } from '../../variables/constants.ts';
import { readEnvFiles } from '../../variables/env-files.ts';
import { envFilesOf, type Found, resolveEnvironment } from '../../variables/resolve.ts';
import {
  type Checked,
  type CheckedEnvironment,
  labelOf,
  labelWidthOf,
  lineOf,
  outcomeOf,
  pingJson,
  renderPing
} from './report.ts';

// One database checked: its variables, its settings, then the server, which must run the
// PostgreSQL bfloo works with
async function checkOne(
  environment: string,
  database: string,
  connection: Parameters<typeof connectionSettings>[0],
  found: ReadonlyMap<string, Found>,
  project: ConnectionProject
): Promise<Checked> {
  // 1. Every variable it reads, with a value here, or it isn't set up here
  const unset = unsetVariables(connection, found);
  if (unset.length > 0) {
    return { database, status: 'not_set_up', variables: unset };
  }

  // 2. Its settings, a refusal of unchecked TLS told apart from the others
  const made = connectionSettings(connection, found, project);
  if ('problem' in made) {
    return {
      database,
      status: 'failed',
      kind: made.unverified === true ? 'weak_tls' : 'settings',
      message: made.problem,
      ...(made.fields === undefined ? {} : { fields: made.fields }),
      ...(made.next === undefined ? {} : { next: made.next }),
      ...(made.fix === undefined ? {} : { fix: made.fix })
    };
  }
  const { settings } = made;

  // 3. What the server says of itself, read in a session that changes nothing; a failure shows its
  // phrase and what it says to do, or, for a wrong password, the variable to check
  const read = await readServer(settings);
  if ('problem' in read) {
    const { what, next, code } = read.problem;
    const variable = code === WRONG_PASSWORD ? passwordVariable(connection) : undefined;
    const advice =
      variable === undefined
        ? next
        : say`check ${asVariable(variable)} with ${asCommand(`bfloo env --env ${environment}`)}`;
    return {
      database,
      status: 'failed',
      kind: 'connection',
      message: what,
      ...(advice === undefined ? {} : { next: advice })
    };
  }
  const { server } = read;

  // 4. A server running another PostgreSQL is refused
  const unsupported = versionProblem(server, settings, SUPPORTED_VERSIONS);
  if (unsupported !== undefined) {
    return { database, status: 'failed', kind: 'unsupported_version', message: [unsupported] };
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

// `PING`'s run: each database covered checked at once, as a report, and the code the run ends
// with
async function run(values: OptionValues, { cwd, shell, progress }: Context): Promise<Outcome> {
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

  // 4. For a person, the spinner, transient, as the report takes its place once every task has
  // settled; none for `--json`, whose line is for a program
  const strict = environment !== undefined;
  const shown = format === 'text' ? progress?.({ transient: true }) : undefined;

  // 5. Each environment's name, then a task for each database, laid out in columns for the spinner
  const width = labelWidthOf(chosen.targets.flatMap(({ databases }) => databases));
  const watched = chosen.targets.map(({ environment: name, databases }) => {
    shown?.line(name, 'bold');
    return databases.map((db) => shown?.task('Connecting…', labelOf(db, width)));
  });

  // 6. Every database covered, checked at once, each task settling on its own result, and
  // reported in the config's order
  const environments: CheckedEnvironment[] = await Promise.all(
    chosen.targets.map(async ({ environment: name, databases }, at) => {
      // 6a. The environment's variables that have a value here, by name, and how whose a file is
      // gets told, asked only where a connection mixes places
      const resolved = resolveEnvironment(config, name, shell, files);
      const found = new Map(
        resolved.variables.flatMap(({ name: variable, found: value }) =>
          value === undefined ? [] : [[variable, value] as const]
        )
      );
      const project: ConnectionProject = {
        root,
        files: resolved.files,
        originOf: (file) => fileOrigin(root, file, shell)
      };

      // 6b. Each database covered in it, checked with those values, its task ended as the report
      // will show it. Every name `targetsOf` gives is one of the environment's connections: one
      // that isn't is a bug
      const connections = config.environments[name]?.connections ?? {};
      return {
        name,
        connections: await Promise.all(
          databases.map(async (db, index) => {
            const connection = connections[db];
            if (connection === undefined) {
              throw new Error(`${name} has no connection '${db}', which targetsOf gave.`);
            }
            const checked = await checkOne(name, db, connection, found, project);
            const { ending, words } = lineOf(checked, strict);
            watched[at]?.[index]?.[ending](plain(words));
            return checked;
          })
        )
      };
    })
  );
  await shown?.finish();

  // 7. The report or its JSON, and the exit code: a failure fails the run, and so does a database
  // not set up when `--env` named its environment, or nothing checked at all
  const { checked, failed } = outcomeOf(environments, strict);
  return {
    exitCode: failed > 0 || checked === 0 ? 1 : 0,
    stdout: format === 'json' ? json(pingJson(environments)) : renderPing(environments, strict),
    stderr: []
  };
}

/**
 * `bfloo ping`: whether each database the config lists can be reached, safely, as it says. Each
 * one covered (every one, or those `--env` and `--db` name) is checked at once: its variables, its
 * settings (TLS that leaves another machine's server unchecked refused unless the connection
 * allows it, and a value of the person's own refused to a host only the project's files name), the
 * connection, and one transaction that changes nothing, which reads the server's
 * version, the role, whether it is a superuser, and the TLS in use. A server running another
 * PostgreSQL than the one bfloo works with fails (`versionProblem`).
 *
 * Exit code 0 when every database checked is reachable; 1 when one failed, when `--env` names an
 * environment with a database not set up here, when nothing could be checked, or when no project
 * is here, or its config can't be read or has problems; 2 when `--env` or `--db` names something
 * the config doesn't have.
 *
 * `--json` gives the same report as one line of JSON on stdout ({@link pingJson}), with the same
 * exit codes: a database that failed is its own `problem` in it (`JsonPingProblem`); no project,
 * a config that can't be read or has problems, or an `--env` or `--db` the config lacks, is a
 * `--json` problem (`JsonProblem`) instead.
 */
export const PING: Command = {
  summary: 'check that each database the config lists can be reached, safely',
  examples: ['bfloo ping', 'bfloo ping --env production --db main'],
  exitCodes: [
    [0, 'all reached'],
    [1, 'one failed, none checked or no sound project'],
    [2, 'a wrong call']
  ],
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
