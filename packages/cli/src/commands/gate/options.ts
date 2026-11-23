// The options of `bfloo gate` checked, pure: the options it shares with `bfloo review`
// (`pipelineOptionsOf`), the target's environment, the switch that lets danger through and the
// record's file. The run (`command.ts`) is given the result

import {
  type PipelineOptions,
  pipelineOptions,
  pipelineOptionsOf,
  textOf
} from '../../pipeline/options.ts';
import { JSON_OPTION } from '../../program/options.ts';
import type { CommandOptions, OptionValues } from '../../program/types.ts';
import type { CallProblem } from '../../program/wrong-call.ts';

/**
 * Every option `bfloo gate` takes, in the order its help lists them: the target's environment and
 * the commit deployed, the options it shares with `bfloo review` (`pipelineOptions`), the switch
 * that lets danger through, the record's file and `--json`. Which are needed is read from here, so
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

/**
 * The options a run is given, checked: the target's environment, the commit deployed (the
 * replay's `start`) and the one being deployed, the team's commands, the time limit in
 * milliseconds, and the rest.
 */
export interface GateOptions extends PipelineOptions {
  /** The config's environment whose database is the target. */
  environment: string;
  /** Whether `--accept-danger` was given. */
  acceptDanger: boolean;
  /** The file to write the gate record to; left out for none. */
  record?: string;
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. `--env`,
 * `--deployed` and `--migrate` are needed, and the shared ones are checked by `pipelineOptionsOf`
 * (the commit deployed is its start). An empty text option reads as left out.
 *
 * @param values - The options as given.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(values: OptionValues): GateOptions | { problems: CallProblem[] } {
  // 1. The target's environment, then the shared options, which hold what is left out, the
  // environment's first as it is the first option of the table
  const environment = textOf(values, 'env');
  const checked = pipelineOptionsOf('gate', GATE_OPTIONS, values, 'deployed');

  // 2. Every problem at once: the environment is required, so one left out is among them
  if (environment === undefined || checked.options === undefined) {
    return { problems: checked.problems };
  }

  // 3. The options that may be left out
  const record = textOf(values, 'record');
  return {
    ...checked.options,
    environment,
    acceptDanger: values['accept-danger'] === true,
    ...(record === undefined ? {} : { record })
  };
}
