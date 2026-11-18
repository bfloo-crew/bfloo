// The options `bfloo review` and `bfloo gate` share, declared once for their help and checked once,
// pure: the head, the team's commands, the time limit and the throwaway database's image

import { asKey, say, type Words } from '@bfloo/words';

import type { CommandOptions, OptionValues } from '../program/types.ts';
import { MS_PER_MINUTE } from '../replay/constants.ts';
import {
  DEFAULT_HEAD,
  DEFAULT_POSTGRES_IMAGE,
  DEFAULT_TIME_LIMIT_MINUTES,
  MAX_TIME_LIMIT_MINUTES
} from './constants.ts';

/**
 * The options both commands take besides their own, as the help lists them after `--base`. The
 * head is what each command says it is, so the rest is declared once.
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
      description: 'The command that runs your migrations, run in a shell in each checkout',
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
      description: `Minutes each command may run, 1 to ${MAX_TIME_LIMIT_MINUTES}; ${DEFAULT_TIME_LIMIT_MINUTES} when left out`
    },
    'postgres-image': {
      type: 'string',
      value: 'image',
      description: `The Docker image of the throwaway PostgreSQL, used when bfloo starts the database itself (BFLOO_REPLAY_DATABASE_URL is not set); ${DEFAULT_POSTGRES_IMAGE} when left out`
    }
  };
}

/** The options both commands share, checked. */
export interface PipelineOptions {
  /** The base, as typed. */
  base: string;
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
  /** The image of the throwaway PostgreSQL bfloo starts; the default when left out. */
  postgresImage: string;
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
 * Checks the options the two commands share. `--base` and `--migrate` are needed, `--time-limit`
 * is a whole number of minutes from 1 to {@link MAX_TIME_LIMIT_MINUTES} (10 when left out, an
 * empty one refused). An empty text option reads as left out.
 *
 * @param values - The options as given.
 * @param baseNeeded - What is said when `--base` is left out, which each command words for itself.
 * @returns The problems, in the order of the call (none when the options are sound), and the
 * options when there are none.
 */
export function pipelineOptionsOf(
  values: OptionValues,
  baseNeeded: Words
): { problems: Words[]; options?: PipelineOptions } {
  // 1. What is needed, and the time limit
  const base = textOf(values, 'base');
  const migrate = textOf(values, 'migrate');
  const minutes = minutesOf(values['time-limit']);

  // 2. Every problem at once
  const problems: Words[] = [];
  if (base === undefined) {
    problems.push(baseNeeded);
  }
  if (migrate === undefined) {
    problems.push(say`${asKey('--migrate')} is needed: the command that runs your migrations.`);
  }
  if (minutes === undefined) {
    problems.push(
      say`${asKey('--time-limit')} is a whole number of minutes from 1 to ${String(MAX_TIME_LIMIT_MINUTES)}.`
    );
  }
  if (base === undefined || migrate === undefined || minutes === undefined) {
    return { problems };
  }

  // 3. The options that have a default or may be left out
  const install = textOf(values, 'install');
  const urlVariable = textOf(values, 'url-variable');
  return {
    problems,
    options: {
      base,
      head: textOf(values, 'head') ?? DEFAULT_HEAD,
      migrate,
      timeLimit: minutes * MS_PER_MINUTE,
      postgresImage: textOf(values, 'postgres-image') ?? DEFAULT_POSTGRES_IMAGE,
      ...(install === undefined ? {} : { install }),
      ...(urlVariable === undefined ? {} : { urlVariable })
    }
  };
}
