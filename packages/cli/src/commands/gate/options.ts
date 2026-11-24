// The options of `bfloo gate` checked, pure: the options it shares with `bfloo review`
// (`pipelineOptionsOf`), the target's environment, the variables its commands also get
// (`--pass-env`), the switch that lets danger through and the record's file. The run
// (`command.ts`) is given the result

import { asCommand, asTyped, asVariable, say } from '@bfloo/words';

import { variableProblem } from '../../config/schema/values.ts';
import {
  type PipelineOptions,
  pipelineOptions,
  pipelineOptionsOf,
  textOf
} from '../../pipeline/options.ts';
import { JSON_OPTION } from '../../program/options.ts';
import type { CommandOptions, OptionValues } from '../../program/types.ts';
import type { CallProblem } from '../../program/wrong-call.ts';
import { DEFAULT_URL_VARIABLE, LIBPQ_VARIABLE } from '../../replay/constants.ts';

/**
 * Every option `bfloo gate` takes, in the order its help lists them: the target's environment and
 * the commit deployed, the options it shares with `bfloo review` (`pipelineOptions`), the
 * variables its commands also get, the switch that lets danger through, the record's file and
 * `--json`. Which are needed is read from here, so
 * the words an error says of an option are the help's.
 */
export const GATE_OPTIONS: CommandOptions = {
  env: {
    type: 'string',
    value: 'name',
    description: 'The environment in the config whose database is the target',
    required: true
  },
  deployed: {
    type: 'string',
    value: 'ref',
    description: 'The commit deployed to the target now',
    required: true
  },
  ...pipelineOptions('The commit to deploy'),
  'pass-env': {
    type: 'string',
    value: 'names',
    description: 'Variables your commands also get, by name, separated by commas'
  },
  'accept-danger': {
    type: 'boolean',
    description:
      "Let through the dangers the project's file doesn't accept, only in a job a person approved; drift is never let through"
  },
  record: {
    type: 'string',
    value: 'file',
    description: "Write the gate record's JSON to this file"
  },
  json: JSON_OPTION
};

// The names `--pass-env` gives, read: separated by commas, a space around a name trimmed, a name
// given twice counted once, in the order given. Each thing wrong is a problem of its own: an empty
// list, an empty name, a name that is not letters, digits and underscores or starts with a digit,
// and a libpq name, which the replay never passes (the address says where it is: `urlVariable`'s
// text, or the default's). An option left out is no names.
function passEnvOf(
  given: string | boolean | undefined,
  urlVariable: string | undefined
): { names: string[]; problems: CallProblem[] } {
  // 1. Left out: nothing is passed
  if (typeof given !== 'string') {
    return { names: [], problems: [] };
  }

  // 2. An empty list, as `--pass-env ""` or blanks alone
  if (given.trim() === '') {
    return {
      names: [],
      problems: [{ summary: say`${asCommand('--pass-env')} needs at least one variable's name` }]
    };
  }

  // 3. Each name read, and what is wrong with it said once
  const names = [...new Set(given.split(',').map((name) => name.trim()))];
  const problems = names.flatMap((name): CallProblem[] => {
    if (name === '') {
      return [{ summary: say`${asCommand('--pass-env')} has an empty name in ${asTyped(given)}` }];
    }
    if (variableProblem(name) !== undefined) {
      return [
        {
          summary: say`${asCommand('--pass-env')} takes variables' names, and ${asTyped(name)} is not one: a name is letters, digits and underscores, and starts with no digit`
        }
      ];
    }
    if (LIBPQ_VARIABLE.test(name)) {
      return [
        {
          summary: say`${asCommand('--pass-env')} can't give ${asTyped(asVariable(name))}: libpq's variables are never passed to your commands; the throwaway's address is in ${asVariable(urlVariable ?? DEFAULT_URL_VARIABLE)}`
        }
      ];
    }
    return [];
  });
  return { names, problems };
}

/**
 * The options a run is given, checked: the target's environment, the commit deployed (the
 * replay's `start`) and the one being deployed, the team's commands, the time limit in
 * milliseconds, and the rest.
 */
export interface GateOptions extends PipelineOptions {
  /** The config's environment whose database is the target. */
  environment: string;
  /**
   * The variables `--pass-env` names, in the order given, each once and trimmed; none when it is
   * left out. They are checked as names, never against the target's variables (`command.ts`
   * does, once the config is read).
   */
  passEnv: string[];
  /** Whether `--accept-danger` was given. */
  acceptDanger: boolean;
  /** The file to write the gate record to; left out for none. */
  record?: string;
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. `--env`,
 * `--deployed` and `--migrate` are needed, and the shared ones are checked by `pipelineOptionsOf`
 * (the commit deployed is its start). An empty text option reads as left out, except
 * `--pass-env`, whose empty list is a problem: its names are trimmed and counted once, and an
 * empty name, a name that is no variable's, and a libpq variable's are each a problem.
 *
 * @param values - The options as given.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(values: OptionValues): GateOptions | { problems: CallProblem[] } {
  // 1. The target's environment, then the shared options, which hold what is left out, the
  // environment's first as it is the first option of the table
  const environment = textOf(values, 'env');
  const checked = pipelineOptionsOf('gate', GATE_OPTIONS, values, 'deployed');

  // 2. The variables `--pass-env` names, each wrong one a problem of its own
  const passed = passEnvOf(values['pass-env'], textOf(values, 'url-variable'));
  const problems = [...checked.problems, ...passed.problems];

  // 3. Every problem at once: the environment is required, so one left out is among them
  if (environment === undefined || checked.options === undefined || passed.problems.length > 0) {
    return { problems };
  }

  // 4. The options that may be left out
  const record = textOf(values, 'record');
  return {
    ...checked.options,
    environment,
    passEnv: passed.names,
    acceptDanger: values['accept-danger'] === true,
    ...(record === undefined ? {} : { record })
  };
}
