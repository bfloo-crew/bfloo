// The options of `bfloo review` checked, pure: what is needed, the time limit's bounds, and the two
// output files told apart. The run (`command.ts`) is given the result

import { resolve } from 'node:path';

import { asKey, say, type Words } from '../../lib/utils/words.ts';
import type { OptionValues } from '../../program/types.ts';
import {
  DEFAULT_HEAD,
  DEFAULT_TIME_LIMIT_MINUTES,
  MAX_TIME_LIMIT_MINUTES,
  MS_PER_MINUTE
} from './constants.ts';

/**
 * The options a run is given, checked: the pull request's two refs, the team's commands, the time
 * limit in milliseconds, and the files to write.
 */
export interface ReviewOptions {
  /** The pull request's base, as typed. */
  base: string;
  /** The pull request's head, as typed; `HEAD` when left out. */
  head: string;
  /** The command that runs the team's migrations. */
  migrate: string;
  /** The command to run first in each checkout; left out for none. */
  install?: string;
  /** The variable the team's tool reads the address from; left out for the default. */
  urlVariable?: string;
  /** The milliseconds each command may run. */
  timeLimit: number;
  /** The file to write the pull request comment to; left out for none. */
  comment?: string;
  /** The file to write the review record to; left out for none. */
  record?: string;
}

// An option's text, or nothing when it was left out or given empty
function textOf(values: OptionValues, name: string): string | undefined {
  const value = values[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

// The time limit in minutes: its default when the option is left out, a whole number from 1 to
// the most a timer holds as given, or nothing for any other text, an empty one included
function minutesOf(value: string | boolean | undefined): number | undefined {
  if (typeof value !== 'string') {
    return DEFAULT_TIME_LIMIT_MINUTES;
  }
  if (!/^[1-9]\d*$/.test(value) || Number(value) > MAX_TIME_LIMIT_MINUTES) {
    return undefined;
  }
  return Number(value);
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. `--base`
 * and `--migrate` are needed, `--time-limit` is a whole number of minutes from 1 to
 * {@link MAX_TIME_LIMIT_MINUTES} (10 when left out, an empty one refused), and `--comment` and
 * `--record` may not name the same file. An empty `--base`, `--head` or other text option reads as
 * left out.
 *
 * @param values - The options as given.
 * @param cwd - The folder the run is in, that the two output files' paths are told apart from.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(
  values: OptionValues,
  cwd: string
): ReviewOptions | { problems: Words[] } {
  // 1. What is needed, and the time limit
  const base = textOf(values, 'base');
  const migrate = textOf(values, 'migrate');
  const minutes = minutesOf(values['time-limit']);
  const comment = textOf(values, 'comment');
  const record = textOf(values, 'record');

  // 2. Every problem at once
  const problems: Words[] = [];
  if (base === undefined) {
    problems.push(
      say`${asKey('--base')} is needed: the pull request's base, a branch or a commit.`
    );
  }
  if (migrate === undefined) {
    problems.push(say`${asKey('--migrate')} is needed: the command that runs your migrations.`);
  }
  if (minutes === undefined) {
    problems.push(
      say`${asKey('--time-limit')} is a whole number of minutes from 1 to ${String(MAX_TIME_LIMIT_MINUTES)}.`
    );
  }
  if (
    comment !== undefined &&
    record !== undefined &&
    resolve(cwd, comment) === resolve(cwd, record)
  ) {
    problems.push(
      say`${asKey('--comment')} and ${asKey('--record')} name the same file: the second would replace the first.`
    );
  }
  if (base === undefined || migrate === undefined || minutes === undefined || problems.length > 0) {
    return { problems };
  }

  // 3. The options that have a default or may be left out
  const install = textOf(values, 'install');
  const urlVariable = textOf(values, 'url-variable');
  return {
    base,
    head: textOf(values, 'head') ?? DEFAULT_HEAD,
    migrate,
    timeLimit: minutes * MS_PER_MINUTE,
    ...(install === undefined ? {} : { install }),
    ...(urlVariable === undefined ? {} : { urlVariable }),
    ...(comment === undefined ? {} : { comment }),
    ...(record === undefined ? {} : { record })
  };
}
