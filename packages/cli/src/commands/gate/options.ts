// The options of `bfloo gate` checked, pure: the options it shares with `bfloo review`
// (`pipelineOptionsOf`), the target's environment, the switch that lets danger through and the
// record's file. The run (`command.ts`) is given the result

import { asKey, say, type Words } from '../../lib/utils/words.ts';
import { type PipelineOptions, pipelineOptionsOf, textOf } from '../../pipeline/options.ts';
import type { OptionValues } from '../../program/types.ts';

/**
 * The options a run is given, checked: the target's environment, the commit deployed and the one
 * being deployed, the team's commands, the time limit in milliseconds, and the rest.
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
 * `--base` and `--migrate` are needed, and the shared ones are checked by `pipelineOptionsOf`. An
 * empty text option reads as left out.
 *
 * @param values - The options as given.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(values: OptionValues): GateOptions | { problems: Words[] } {
  // 1. The target's environment, then the shared options
  const environment = textOf(values, 'env');
  const checked = pipelineOptionsOf(
    values,
    say`${asKey('--base')} is needed: the commit already deployed to the target.`
  );

  // 2. Every problem at once, the environment's first as it is the first option
  const problems = [...checked.problems];
  if (environment === undefined) {
    problems.unshift(
      say`${asKey('--env')} is needed: the environment in the config whose database is the target.`
    );
  }
  if (environment === undefined || checked.options === undefined) {
    return { problems };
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
