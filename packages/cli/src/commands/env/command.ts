// `bfloo env`: where each variable the config reads comes from, per environment, and never a
// value. The reading is done here, around the pure report (`renderEnv`)

import { listed, nearest } from '../../lib/utils/index.ts';
import type { Outcome } from '../../output/index.ts';
import {
  type Command,
  type Context,
  type OptionValues,
  withoutConfig
} from '../../program/index.ts';
import { loadConfig } from '../../project/index.ts';
import { envFilesOf, readEnvFiles, resolveEnvironment } from '../../variables/index.ts';
import { renderEnv } from './report.ts';

// `ENV`'s run: where each variable comes from, as a report, and the code the run ends with
async function run(values: OptionValues, { cwd, shell }: Context): Promise<Outcome> {
  // 1. The project's config, or the outcome saying why there is none
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd);
  }
  const { config, root } = loaded;

  // 2. The environments to show: every one, or the one `--env` names, if the config has it
  const names = Object.keys(config.environments);
  const asked = typeof values.env === 'string' ? values.env : undefined;
  if (asked !== undefined && !names.includes(asked)) {
    return unknownEnvironment(asked, names);
  }
  const shown = asked === undefined ? names : [asked];

  // 3. The `.env` files the shown environments read, each read once. A file only another
  // environment lists is never opened: it holds nothing this run shows, and may not be readable
  // here
  const files = readEnvFiles(root, [...new Set(shown.flatMap((name) => envFilesOf(config, name)))]);

  // 4. Where each shown environment's variables come from, as the report
  const environments = shown.map((name) => ({
    name,
    ...resolveEnvironment(config, name, shell, files)
  }));
  const report = renderEnv(environments, files);

  // 5. The exit code: asked about one environment, a variable not set fails the run, so a CI step
  // can rely on it; across them all it is a report, as production's are rarely on a laptop
  const unset = environments.flatMap(({ variables }) =>
    variables.filter(({ found }) => found === undefined)
  ).length;
  if (asked === undefined || unset === 0) {
    return { exitCode: 0, stdout: report, stderr: [] };
  }
  const variables = unset === 1 ? "1 variable isn't" : `${unset} variables aren't`;
  return { exitCode: 1, stdout: report, stderr: [[`${variables} set in ${asked}.`]] };
}

// The wrong call of an environment the config doesn't have, with the one it likely meant
function unknownEnvironment(asked: string, names: readonly string[]): Outcome {
  const meant = nearest(asked, names);
  return {
    exitCode: 2,
    stdout: [],
    stderr: [
      [
        meant === undefined
          ? `Unknown environment '${asked}': the environments are ${listed(names)}.`
          : `Unknown environment '${asked}': did you mean '${meant}'?`
      ]
    ]
  };
}

/**
 * `bfloo env`: where each variable the config reads comes from, in every environment or the one
 * `--env` names, and never a value.
 *
 * Exit code 0 when the report is shown; 1 when `--env` names an environment with a variable not
 * set (said on stderr too), or when no project is here, or its config can't be read or has
 * problems; 2 when `--env` names an environment the config doesn't have.
 */
export const ENV: Command = {
  summary: "Show where the config's variables come from, never their values",
  options: {
    env: {
      type: 'string',
      value: 'name',
      description: 'Only this environment; a variable not set fails the run'
    }
  },
  run
};
