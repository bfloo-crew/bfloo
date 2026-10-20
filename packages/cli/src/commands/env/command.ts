// `bfloo env`: where each variable the config reads comes from, per environment, and never a
// value. The reading is done here, around the pure report (`renderEnv`)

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
import { envJson, renderEnv } from './report.ts';

// `ENV`'s run: where each variable comes from, as a report, and the code the run ends with
async function run(values: OptionValues, { cwd, shell }: Context): Promise<Outcome> {
  // 1. The project's config, or the outcome saying why there is none, in the form asked for
  const format = formatOf(values);
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd, format);
  }
  const { config, root } = loaded;

  // 2. The environments to show: every one, or the one `--env` names, if the config has it
  const asked = typeof values.env === 'string' ? values.env : undefined;
  const chosen = targetsOf(config, asked === undefined ? {} : { environment: asked });
  if ('problem' in chosen) {
    return unknownTarget(chosen, format);
  }
  const shown = chosen.targets.map(({ environment }) => environment);

  // 3. The `.env` files the shown environments read, each read once. A file only another
  // environment lists is never opened: it holds nothing this run shows, and may not be readable
  // here
  const files = readEnvFiles(root, [...new Set(shown.flatMap((name) => envFilesOf(config, name)))]);

  // 4. Where each shown environment's variables come from, as the report or its JSON
  const environments = shown.map((name) => ({
    name,
    ...resolveEnvironment(config, name, shell, files)
  }));
  const report =
    format === 'json' ? json(envJson(environments, files)) : renderEnv(environments, files);

  // 5. The exit code: asked about one environment, a variable not set fails the run, so a CI step
  // can rely on it; across them all it is a report, as production's are rarely on a laptop. A
  // variable set only to nothing counts as not set. The JSON says which in each variable's
  // status, so only the text adds a line
  const unset = environments.flatMap(({ variables }) =>
    variables.filter(({ found }) => found === undefined)
  ).length;
  if (asked === undefined || unset === 0) {
    return { exitCode: 0, stdout: report, stderr: [] };
  }
  const variables = unset === 1 ? "1 variable isn't" : `${unset} variables aren't`;
  return {
    exitCode: 1,
    stdout: report,
    stderr: format === 'json' ? [] : [[`${variables} set in ${asked}.`]]
  };
}

/**
 * `bfloo env`: where each variable the config reads comes from, in every environment or the one
 * `--env` names, and never a value.
 *
 * Exit code 0 when the report is shown; 1 when `--env` names an environment with a variable not
 * set, or set only to nothing (said on stderr too), or when no project is here, or its config
 * can't be read or has problems; 2 when `--env` names an environment the config doesn't have.
 *
 * `--json` gives the same report as one line of JSON on stdout ({@link envJson}), and each problem
 * in it as a `--json` problem, with the same exit codes.
 */
export const ENV: Command = {
  summary: "Show where the config's variables come from, never their values",
  options: {
    env: {
      type: 'string',
      value: 'name',
      description: 'Only this environment; a variable not set fails the run'
    },
    json: JSON_OPTION
  },
  run
};
