// The options `bfloo review` and `bfloo gate` share, declared once for their help and checked once,
// pure: the head, the team's commands, the time limit and the throwaway database's image

import { asCommand, asTyped, plain, say } from '@bfloo/words';

import { lowercaseFirst, withFullStop } from '../lib/utils/english.ts';
import { optionLabel } from '../program/options.ts';
import type { CommandOptions, OptionValues } from '../program/types.ts';
import { callOf, type CallProblem } from '../program/wrong-call.ts';
import { MS_PER_MINUTE } from '../replay/constants.ts';
import { DEFAULT_HEAD, DEFAULT_TIME_LIMIT_MINUTES, MAX_TIME_LIMIT_MINUTES } from './constants.ts';

/**
 * The options both commands take besides their own, as the help lists them after the option that
 * names the commit the replay starts from. The head is what each command says it is, so the rest
 * is declared once.
 *
 * @param head - What `--head` is in the command's words, without what is said of it when left out
 * (`HEAD` is added): "The pull request's head" for a review, "The commit to deploy" for a gate.
 * @returns The options, in the order the help lists them.
 */
export function pipelineOptions(head: string): CommandOptions {
  return {
    head: {
      type: 'string',
      value: 'ref',
      description: `${head}; ${DEFAULT_HEAD} when left out`
    },
    migrate: {
      type: 'string',
      value: 'command',
      description: 'The command that runs your migrations',
      required: true
    },
    install: {
      type: 'string',
      value: 'command',
      description: "A command to run first in each checkout, such as 'npm ci'"
    },
    'url-variable': {
      type: 'string',
      value: 'name',
      description:
        'The variable your tool reads the database address from; DATABASE_URL when left out'
    },
    'time-limit': {
      type: 'string',
      value: 'minutes',
      description: `Minutes each command may run; ${DEFAULT_TIME_LIMIT_MINUTES} when left out`
    },
    'engine-image': {
      type: 'string',
      value: 'image',
      description:
        "The throwaway PostgreSQL's image; the config's image, else the pinned postgres image of the major the replay needs, when left out"
    }
  };
}

/** The options both commands share, checked. */
export interface PipelineOptions {
  /**
   * The ref the replay starts from, as typed, in whichever option the command takes it: the pull
   * request's base for a review, the commit deployed for a gate (as of 2026-11-23).
   */
  start: string;
  /**
   * The long name of the option that gave `start` (`base` or `deployed`); a message names the
   * commit by it.
   */
  startOption: string;
  /** The head, as typed; `HEAD` when left out. */
  head: string;
  /** The command that runs the team's migrations. */
  migrate: string;
  /** The command to run first in each checkout; left out for none. */
  install?: string;
  /** The variable the team's tool reads the address from; left out for the default. */
  urlVariable?: string;
  /** The milliseconds each command may run. */
  timeLimit: number;
  /**
   * The image of the throwaway PostgreSQL bfloo starts, as `--engine-image` gave it; left out for
   * the config's `image` or the pinned image of the major the replay needs (as of 2026-11-28: a
   * command chooses the config's, `chooseReviewImage`, and gives `replayOrRefuse` the one chosen,
   * which chooses the pinned image of the major when it has none).
   */
  engineImage?: string;
}

/**
 * An option's text, or nothing when it was left out or given empty.
 *
 * @param values - The options as given.
 * @param name - The option's long name.
 * @returns The text; `undefined` when absent, empty or a switch.
 */
export function textOf(values: OptionValues, name: string): string | undefined {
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
 * Says which of a command's required options a call left out, as one problem: how many, then each
 * with its value and its description as the command's table gives them, so the words of an option
 * have one source, the help's. `--json` gets the summary as a message, then one for each option.
 *
 * @param command - The command's name, as typed after `bfloo`.
 * @param table - The command's options, by long name.
 * @param values - The options as given; an empty text reads as left out.
 * @returns The problem; `undefined` when every required option was given.
 */
export function missingOptions(
  command: string,
  table: CommandOptions,
  values: OptionValues
): CallProblem | undefined {
  // 1. The required options the call lacks, in the table's order
  const missing = Object.entries(table).filter(
    ([name, { required }]) => required === true && textOf(values, name) === undefined
  );
  if (missing.length === 0) {
    return undefined;
  }

  // 2. One problem: the count in its summary, each option a field, and a message for each, the
  // help's description read as a phrase after the option, so lowercase (a marked one is kept as
  // it is, as its first word is a thing's own)
  const count = `${missing.length} more ${missing.length === 1 ? 'option' : 'options'}`;
  const summary = say`${asCommand(callOf(command))} needs ${count}`;
  return {
    summary,
    fields: missing.map(([name, option]) => ({
      label: optionLabel(name, option),
      value:
        typeof option.description === 'string'
          ? [lowercaseFirst(option.description)]
          : option.description
    })),
    messages: [
      withFullStop(plain(summary)),
      ...missing.map(
        ([name, option]) =>
          `--${name} is needed: ${withFullStop(lowercaseFirst(plain(say`${option.description}`)))}`
      )
    ]
  };
}

/**
 * Checks the options the two commands share. What is needed is what the command's table marks
 * `required` (`missingOptions`: the start option and `--migrate`, with any other it requires);
 * `--time-limit` is a whole number of minutes from 1 to {@link MAX_TIME_LIMIT_MINUTES} (10 when
 * left out, an empty one refused); a refused one is echoed as typed, in the problem. An empty text
 * option reads as left out.
 *
 * @param command - The command's name, as typed after `bfloo`.
 * @param table - The command's options, by long name.
 * @param values - The options as given.
 * @param startOption - The long name of the option that gives the commit the replay starts from
 * (`base` for a review, `deployed` for a gate).
 * @returns The problems, in the order of the call (none when the options are sound): what is left
 * out as one, then each bad value; and the options when there are none.
 */
export function pipelineOptionsOf(
  command: string,
  table: CommandOptions,
  values: OptionValues,
  startOption: string
): { problems: CallProblem[]; options?: PipelineOptions } {
  // 1. What is needed, and the time limit
  const start = textOf(values, startOption);
  const migrate = textOf(values, 'migrate');
  const minutes = minutesOf(values['time-limit']);

  // 2. Every problem at once: what is left out, then the time limit
  const problems: CallProblem[] = [];
  const missing = missingOptions(command, table, values);
  if (missing !== undefined) {
    problems.push(missing);
  }
  if (minutes === undefined) {
    // A limit left out has its default, so a refused one was given as text: echoed as typed, as
    // `--rows-time-limit` does
    problems.push({
      summary: say`${asCommand('--time-limit')} must be a whole number of minutes from 1 to ${String(MAX_TIME_LIMIT_MINUTES)}, not ${asTyped(String(values['time-limit']))}`
    });
  }
  // Any problem ends it; `start` and `migrate` are checked again only to narrow them for the types,
  // as the table's `required` is what says them missing
  if (
    missing !== undefined ||
    start === undefined ||
    migrate === undefined ||
    minutes === undefined
  ) {
    return { problems };
  }

  // 3. The options that have a default or may be left out
  const install = textOf(values, 'install');
  const urlVariable = textOf(values, 'url-variable');
  const engineImage = textOf(values, 'engine-image');
  return {
    problems,
    options: {
      start,
      startOption,
      head: textOf(values, 'head') ?? DEFAULT_HEAD,
      migrate,
      timeLimit: minutes * MS_PER_MINUTE,
      ...(engineImage === undefined ? {} : { engineImage }),
      ...(install === undefined ? {} : { install }),
      ...(urlVariable === undefined ? {} : { urlVariable })
    }
  };
}
