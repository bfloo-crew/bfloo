// Which PostgreSQL major `bfloo review` replays on, chosen once and pure (as of 2026-11-25): the
// option, else the config's keys, else the major of the database given, else the default, and
// where it came from said as the words a footer puts after the version

import { asCommand, asPath, asVariable, plain, say, type Words } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { withFullStop } from '../lib/utils/english.ts';
import type { CallProblem } from '../program/wrong-call.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { DATABASE_VARIABLE, DEFAULT_POSTGRES_MAJOR } from './constants.ts';
import { postgresMajorOf } from './expected-major.ts';
import type { PostgresMajor, ReplayExpectation } from './types.ts';

/** One database a review replays, as the major its config key says. */
export interface DatabaseKey {
  /** The database's name in the config. */
  name: string;
  /** Its `version`; left out when the database has no key, so it has no say. */
  major?: PostgresMajor;
}

/**
 * Reads the `version` of the databases a review replays: every database of the project, or the
 * one `--db` names. Pure.
 *
 * @param databases - The config's databases, by name, each with its `version` if it has one (the
 * config's schema holds it to a whole number 15 to 18).
 * @param only - The one database `--db` names; left out for every database.
 * @returns The databases in the config's order, each with its major when it has a key; a name
 * the config lacks is left out (the command refuses it before).
 */
export function databaseKeysOf(
  databases: Readonly<Record<string, { version?: number | undefined }>>,
  only?: string
): DatabaseKey[] {
  return Object.entries(databases)
    .filter(([name]) => only === undefined || name === only)
    .map(([name, { version: written }]) => {
      const major = written === undefined ? undefined : postgresMajorOf(written);
      return { name, ...(major === undefined ? {} : { major }) };
    });
}

/**
 * A review that is a wrong call: the problem, which links the config's page, and the one next step
 * to put it right. What a choice that can't be made (`chooseReviewMajor`, `chooseReviewSchemas`)
 * and a folder with no config (`needsConfig`) give.
 */
export interface ReviewWrongCall {
  /**
   * What is wrong, with the fields that tell it (for databases that disagree, each one and its
   * major or its schemas); a script's message holds all.
   */
  problem: CallProblem;
  /** What to do: the one step, or both ways out when there are two. */
  next: Words;
}

/**
 * Says that the databases a review replays set a config key differently, as the wrong call it is
 * (as of 2026-11-28): what is wrong, each database with its value, and the way out, in the one
 * sentence a script reads too. What `chooseReviewMajor`, `chooseReviewImage` and
 * `chooseReviewSchemas` share.
 *
 * @param call - What the call says.
 * @param call.summary - What is wrong, as one sentence.
 * @param call.fields - Each database and its value, in the config's order.
 * @param call.listed - The same rows as plain text, for the script's sentence.
 * @param call.next - The way out, or both ways.
 * @returns The wrong call, whose problem links the config's page.
 */
export function disagreeingKeysCall(call: {
  summary: Words;
  fields: { label: string; value: Words }[];
  listed: string;
  next: Words;
}): ReviewWrongCall {
  const { summary, fields, listed, next } = call;
  return {
    problem: {
      summary,
      fields,
      messages: [`${withFullStop(`${plain(summary)} (${listed})`)} Next: ${plain(next)}`],
      see: CONFIG_PROBLEM_DOCS
    },
    next
  };
}

// Said when the databases' keys disagree: what is wrong, with each database and its major, and
// both ways out
function disagreement(keys: readonly (DatabaseKey & { major: PostgresMajor })[]): ReviewWrongCall {
  return disagreeingKeysCall({
    summary: say`${asPath(CONFIG_FILE)} names different PostgreSQL versions for the databases a review replays on one throwaway database`,
    fields: keys.map(({ name, major }) => ({
      label: name,
      value: say`PostgreSQL ${String(major)}`
    })),
    listed: keys.map(({ name, major }) => `${name} ${major}`).join(', '),
    next: say`replay one database with ${asCommand('--db <name>')}, or say the version with ${asCommand('--engine-version')}.`
  });
}

/**
 * Chooses the PostgreSQL major a review replays on, in this order:
 *
 * 1. the option, `--engine-version`;
 * 2. the `version` of the databases the review replays (every database of the project, or
 *    the one `--db` names): a database without the key has no say, and the keys that are set must
 *    agree, else the review is a wrong call naming each database and its major with both ways out;
 * 3. the database given in `BFLOO_REPLAY_DATABASE_URL`, whose own major is taken once it answers
 *    (`follows`; the replay reads it before any command runs, as the throwaway is not reached yet),
 *    since a team that gives a database of a major has said which;
 * 4. the default, `DEFAULT_POSTGRES_MAJOR`.
 *
 * Pure.
 *
 * @param input - What the run has.
 * @param input.option - The major `--engine-version` gave; left out when it was not given.
 * @param input.databases - The databases the review replays, in the config's order, each with its
 * key if it has one; at least one, as a sound config lists a database (`databaseKeysOf`).
 * @param input.given - Whether the throwaway is a database given in `BFLOO_REPLAY_DATABASE_URL`.
 * @returns What the replay is told of the major (`ReplayExpectation`); or the wrong call of keys
 * that do not agree ({@link ReviewWrongCall}).
 */
export function chooseReviewMajor(input: {
  option?: PostgresMajor;
  databases: readonly DatabaseKey[];
  given: boolean;
}): { expected: ReplayExpectation } | ReviewWrongCall {
  // 1. The option wins over everything
  if (input.option !== undefined) {
    return { expected: { major: input.option, because: { found: 'option' } } };
  }

  // 2. The keys that are set must agree, each database one vote
  const keys = input.databases.flatMap(({ name, major }) =>
    major === undefined ? [] : [{ name, major }]
  );
  const [first] = keys;
  if (first !== undefined) {
    if (keys.some(({ major }) => major !== first.major)) {
      return disagreement(keys);
    }
    return {
      expected: {
        major: first.major,
        because: { found: 'config', databases: keys.map(({ name }) => name) }
      }
    };
  }

  // 3. A database given has said which major, by running it
  if (input.given) {
    return { expected: { follows: 'given' } };
  }

  // 4. Nothing said: the default
  return { expected: { major: DEFAULT_POSTGRES_MAJOR, because: { found: 'default' } } };
}

/**
 * Says where a major came from, for the footer to put after the version, when something chose
 * it: the option, the config's key, or the database given in the variable, whose own major the
 * replay follows (as of 2026-11-27). The default says nothing, as nothing said it, and a gate's
 * database says it by itself.
 *
 * @param expected - What the replay was told of the major.
 * @returns The words in parentheses: `(--engine-version)`, `(bfloo/config.yaml)` or
 * `(BFLOO_REPLAY_DATABASE_URL)`; `undefined` for the others.
 */
export function majorSourceWords(expected: ReplayExpectation): Words | undefined {
  // 1. The words for the database given, whose major is read once it answers: said the same
  // whether the replay follows it or it was the cause
  const databaseWords = say`(${asVariable(DATABASE_VARIABLE)})`;
  if ('follows' in expected) {
    return databaseWords;
  }

  // 2. The cause of the others
  // No `default` clause, so a cause added to `MajorCause` fails to compile until it is said here
  switch (expected.because.found) {
    case 'option':
      return say`(${asCommand('--engine-version')})`;
    case 'config':
      return say`(${asPath(CONFIG_FILE)})`;
    case 'given':
      return databaseWords;
    case 'default':
    case 'database':
      return undefined;
  }
}
