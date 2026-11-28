// `bfloo init`'s questions, given a way to ask: which address, when several differ; the variable,
// when none was found; which schemas to compare; and the plan confirmed, its names (and that
// variable) and its schemas edited on `e`. Each answered, or the run ends with nothing written;
// decided from the plan alone, so every path is a unit test with a scripted `ask`

import { type Answer, chooseQuestion, confirmQuestion, textQuestion } from '@bfloo/terminal';
import { asCommand, asName, asPath, asTyped, plain, say } from '@bfloo/words';

import { schemaNameProblem } from '../../config/rules/listed-schemas.ts';
import { nameProblem } from '../../config/schema/mappings.ts';
import { variableProblem } from '../../config/schema/values.ts';
import { lookOf, looks } from '../../output/terminal.ts';
import type { Context } from '../../program/types.ts';
import { SUGGESTED_SCHEMAS } from './constants.ts';
import { foundWords, planLines, planNotes } from './report.ts';
import type { Found, Plan } from './types.ts';

/** A way to ask the person a question, as the run's `Context` gives one on a terminal. */
export type Ask = NonNullable<Context['ask']>;

/** Which of a plan's names the options gave, so `e` doesn't ask them again. */
export interface Given {
  /** Whether `--db` named the database. */
  database: boolean;
  /** Whether `--env` named the environment. */
  environment: boolean;
}

/**
 * What confirming the plan came to, by `found`.
 *
 * | `found`      | When                                                  |
 * | ------------ | ----------------------------------------------------- |
 * | `confirmed`  | The person said yes: the plan, as they left it        |
 * | `declined`   | The person said no                                    |
 * | `unanswered` | No answer came, as the input ended                    |
 */
export type Confirmed =
  | {
      /** The person said yes. */
      found: 'confirmed';
      /** The plan to write, as the person left it. */
      plan: Plan;
    }
  | {
      /** The person said no. */
      found: 'declined';
    }
  | {
      /** No answer came, as the input ended. */
      found: 'unanswered';
    };

/**
 * Asks which address bfloo should read, when guesses holding different addresses were found:
 * each on a numbered row, its variables and files, the likeliest the default.
 *
 * @param guesses - The guesses, likeliest first, by their variables and files.
 * @param ask - How to ask.
 * @returns The chosen one's place among them, from 0, or why no answer came.
 */
export function askWhichGuess(guesses: readonly Found[], ask: Ask): Promise<Answer<number>> {
  return ask(
    chooseQuestion({
      text: 'Several addresses found: which should bfloo read?',
      choices: guesses.map((found, index) => ({ label: looks(foundWords(found)), value: index }))
    })
  );
}

/**
 * Asks which variable will hold the address, when none was found: above the question, why (the
 * plan's notes, unless shown already) and the file it will be set in; the fallback the default; a
 * name that breaks the variable rule is asked again (`variableProblem`).
 *
 * @param plan - What init plans to write, with no address found ({@link Plan}).
 * @param ask - How to ask.
 * @param withNotes - Whether to show the plan's notes above it, as the first question does.
 * @returns The variable's name, or why no answer came.
 */
export function askVariable(plan: Plan, ask: Ask, withNotes = true): Promise<Answer<string>> {
  return ask(
    textQuestion({
      text: 'Which variable will hold the address?',
      default: plan.found.variables[0] ?? '',
      defaultLook: lookOf('variable'),
      check: variableProblem,
      above: [
        ...(withNotes ? planNotes(plan) : []),
        say`bfloo will read it from ${asPath(plan.found.files[0] ?? '')}.`
      ].map(looks)
    })
  );
}

// The names an answer lists: what is between its commas, each with its spaces trimmed
function schemasOf(answer: string): string[] {
  return answer.split(',').map((name) => name.trim());
}

// Why a list of schemas can't be written to the config, as the config's own rules judge it (an
// empty name, a name it refuses, a name listed twice); `undefined` when it can
function schemasProblem(answer: string): string | undefined {
  const seen = new Set<string>();
  for (const name of schemasOf(answer)) {
    // 1. An empty name: a comma with nothing beside it
    if (name === '') {
      return "A schema's name can't be empty: separate the names with commas.";
    }

    // 2. A name the config refuses, or one already listed
    const refusal = schemaNameProblem(name);
    if (refusal !== undefined) {
      return plain(say`${asTyped(asName(name))} can't be listed: ${refusal}.`);
    }
    if (seen.has(name)) {
      return plain(say`${asTyped(asName(name))} is listed twice: list each schema once.`);
    }
    seen.add(name);
  }
  return undefined;
}

/**
 * Asks which schemas the database's migrations make, the ones `review` and `gate` will compare:
 * the names separated by commas, `public` offered as the default. Said above it that the list is
 * the person's to write, as bfloo never connects to read it; a name the config refuses
 * (`schemaNameProblem`), an empty one or one listed twice is asked again with why.
 *
 * @param ask - How to ask.
 * @param offered - The names offered as the default: `SUGGESTED_SCHEMAS` the first time, the
 * plan's own list when `e` asks again.
 * @returns The names, each with the spaces around it dropped, or why no answer came.
 */
export async function askSchemas(
  ask: Ask,
  offered: readonly string[] = SUGGESTED_SCHEMAS
): Promise<Answer<string[]>> {
  const answer = await ask(
    textQuestion({
      text: 'Which schemas should bfloo compare? (separate several with commas)',
      default: offered.join(', '),
      defaultLook: lookOf('name'),
      check: schemasProblem,
      above: [
        say`List every schema your migrations make: ${asCommand('bfloo review')} and ${asCommand('bfloo gate')} compare these and no others.`,
        say`bfloo init never connects to your database, so it can't read them for you.`
      ].map(looks)
    })
  );
  return 'problem' in answer ? answer : { answer: schemasOf(answer.answer) };
}

/**
 * Shows the plan and asks "Write it?": yes writes it, no ends the run, and `e` asks the names the
 * options didn't give (and, when no address was found, its variable) and the schemas, the plan's
 * list the default, then shows the plan again. `e` is always offered, as no option gives the
 * schemas. Only an answer typed once the plan shows counts (`fresh`): an Enter pressed before it
 * never writes a plan unseen.
 *
 * @param plan - What init plans to write ({@link Plan}).
 * @param given - The names the options gave ({@link Given}).
 * @param ask - How to ask.
 * @param notesShown - Whether the plan's notes were shown already, above an earlier question, so
 * the plan leaves them out.
 * @returns What it came to ({@link Confirmed}).
 */
export async function confirmPlan(
  plan: Plan,
  given: Given,
  ask: Ask,
  notesShown = false
): Promise<Confirmed> {
  // 1. The plan, then the question; yes, no, `e` to edit (always offered: the schemas are never
  // given by an option), or no answer
  let current = plan;
  for (;;) {
    const answer = await ask(
      confirmQuestion({
        text: 'Write it?',
        default: true,
        others: ['edit'],
        above: planLines(current, !notesShown).map(looks),
        fresh: true
      })
    );
    if ('problem' in answer) {
      return { found: 'unanswered' };
    }
    if (answer.answer !== 'edit') {
      return answer.answer ? { found: 'confirmed', plan: current } : { found: 'declined' };
    }

    // 2. Edited, then shown again
    const edited = await edit(current, given, ask);
    if ('problem' in edited) {
      return { found: 'unanswered' };
    }
    current = edited.plan;
  }
}

// Asks each name the options didn't give, the variable when no address was found, and the schemas,
// the plan's own the default, then gives the plan with the answers
async function edit(
  plan: Plan,
  given: Given,
  ask: Ask
): Promise<{ plan: Plan } | { problem: string }> {
  // 1. The database's name, unless `--db` gave it
  let { database, environment } = plan;
  if (!given.database) {
    const answer = await ask(
      textQuestion({ text: 'Database name', default: database, check: nameProblem })
    );
    if ('problem' in answer) {
      return answer;
    }
    database = answer.answer;
  }

  // 2. The environment's name, unless `--env` gave it
  if (!given.environment) {
    const answer = await ask(
      textQuestion({ text: 'Environment name', default: environment, check: nameProblem })
    );
    if ('problem' in answer) {
      return answer;
    }
    environment = answer.answer;
  }

  // 3. The variable, when no address was found; a found one's are the guess's own
  let edited: Plan = { ...plan, database, environment };
  if (plan.source === 'none') {
    const variable = await askVariable(plan, ask, false);
    if ('problem' in variable) {
      return variable;
    }
    edited = withVariable(edited, variable.answer);
  }

  // 4. The schemas, the plan's list the default
  const schemas = await askSchemas(ask, plan.schemas);
  if ('problem' in schemas) {
    return schemas;
  }
  return { plan: { ...edited, schemas: schemas.answer, schemasAsked: true } };
}

/**
 * Gives a plan with no address found reading its address from another variable.
 *
 * @param plan - The plan, with no address found.
 * @param variable - The variable's name, checked by the variable rule.
 * @returns The plan, its connection and variables changed.
 */
export function withVariable(plan: Plan, variable: string): Plan {
  return {
    ...plan,
    connection: { url: { env: variable } },
    found: { ...plan.found, variables: [variable] }
  };
}
