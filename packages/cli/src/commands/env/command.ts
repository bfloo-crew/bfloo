// `bfloo env`: where each variable the config reads comes from, per environment, and never a
// value. The reading is done around a pure report (renderEnv), which the unit specs check whole

import { listed } from '../../lib/problems.ts';
import { nearest } from '../../lib/utils/nearest.ts';
import type { Line, Outcome, Text } from '../../output/terminal.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { loadConfig } from '../../project/load.ts';
import { type EnvFile, readEnvFiles } from '../../variables/env-files.ts';
import {
  envFilesOf,
  type FileLine,
  type Place,
  type Resolution,
  resolveEnvironment,
  type Variable
} from '../../variables/resolve.ts';

/** One environment's variables, as {@link renderEnv} shows them: its name, and its resolution. */
export interface EnvironmentReport extends Resolution {
  /** The environment's name. */
  name: string;
}

/**
 * Renders where each environment's variables come from, never a value, then what a person should
 * know about the `.env` files:
 *
 * - each environment's name, in bold, then each variable it reads and where it is found: `the
 *   shell`, or a file and its line; a file whose value the shell hides is named beside it; one set
 *   only to nothing says where; one found nowhere says where it was looked for;
 * - then, after a blank line, each file listed but not there or that can't be read, and each value
 *   an unquoted `#` cut short, each once.
 *
 * @param environments - Each environment shown, in order.
 * @param files - Every `.env` file the config lists, read, by its path as listed.
 * @returns The lines to print.
 */
export function renderEnv(
  environments: readonly EnvironmentReport[],
  files: ReadonlyMap<string, EnvFile>
): Text {
  const width = Math.max(
    0,
    ...environments.flatMap(({ variables }) => variables.map(({ name }) => name.length))
  );
  const report = environments.flatMap(({ name, variables, files: order }): Line[] => [
    [{ text: name, style: 'bold' }],
    ...(variables.length === 0
      ? [['  reads no variables']]
      : variables.map((variable) => [
          `  ${variable.name.padEnd(width)}  ${whereFrom(variable, order)}`
        ]))
  ]);

  const used = [...new Set(environments.flatMap(({ files: order }) => order))];
  const notes = new Set([
    ...used.flatMap((file) => {
      const read = files.get(file);
      if (read?.found === 'missing') {
        return [`${file} is listed but doesn't exist.`];
      }
      if (read?.found === 'unreadable') {
        return [`${file} can't be read: ${read.reason}.`];
      }
      return [];
    }),
    ...environments
      .flatMap(({ variables }) => variables)
      .flatMap(({ name, found }) =>
        found?.source.from === 'file' && found.source.cut
          ? [
              `${name} in ${where(found.source)}: the value stops at '#', and the rest is read as ` +
                'a comment. Quote the value to keep it.'
            ]
          : []
      )
  ]);
  return notes.size === 0 ? report : [...report, [], ...[...notes].map((note) => [note])];
}

function whereFrom(variable: Variable, files: readonly string[]): string {
  const { found } = variable;
  if (found === undefined) {
    if (variable.empty !== undefined) {
      return `set but empty in ${place(variable.empty)}`;
    }
    const places = ['the shell', ...files];
    const last = places.pop();
    return `not set: looked in ${places.length === 0 ? last : `${places.join(', ')} and ${last}`}`;
  }
  if (found.source.from === 'file') {
    return where(found.source);
  }
  return found.source.hides === undefined
    ? 'the shell'
    : `the shell (${where(found.source.hides)}, has another value, not used)`;
}

function place(found: Place): string {
  return found.from === 'shell' ? 'the shell' : where(found);
}

function where({ file, line }: FileLine): string {
  return line === undefined ? file : `${file}, line ${line}`;
}

async function run(values: OptionValues, { cwd, shell }: Context): Promise<Outcome> {
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd);
  }
  const { config, root } = loaded;
  const names = Object.keys(config.environments);
  const asked = typeof values.env === 'string' ? values.env : undefined;
  if (asked !== undefined && !names.includes(asked)) {
    return unknownEnvironment(asked, names);
  }

  const shown = asked === undefined ? names : [asked];
  const files = readEnvFiles(root, [...new Set(names.flatMap((name) => envFilesOf(config, name)))]);
  const environments = shown.map((name) => ({
    name,
    ...resolveEnvironment(config, name, shell, files)
  }));
  const report = renderEnv(environments, files);

  // Asked about one environment, a variable not set fails the run, so a CI step can rely on it;
  // across them all it is a report, and production's are rarely on a laptop
  const unset = environments.flatMap(({ variables }) =>
    variables.filter(({ found }) => found === undefined)
  ).length;
  if (asked === undefined || unset === 0) {
    return { exitCode: 0, stdout: report, stderr: [] };
  }
  const variables = unset === 1 ? "1 variable isn't" : `${unset} variables aren't`;
  return { exitCode: 1, stdout: report, stderr: [[`${variables} set in ${asked}.`]] };
}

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
