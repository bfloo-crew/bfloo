// Which schemas `bfloo review` compares, chosen once and pure (as of 2026-11-28): the `schemas` of
// the databases a review replays, which must be the same set, as the replay runs on one throwaway
// database whatever databases the config lists

import { asCommand, asName, asPath, plain, say } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { withFullStop } from '../lib/utils/english.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { commaWords } from './compared-schemas.ts';
import type { ReviewWrongCall } from './review-major.ts';

/** One database a review replays, with the schemas its config key lists. */
export interface DatabaseSchemas {
  /** The database's name in the config. */
  name: string;
  /** Its `schemas`, in the config's order; at least one (the config's schema holds it). */
  schemas: readonly string[];
}

/**
 * Reads the `schemas` of the databases a review replays: every database of the project, or the one
 * `--db` names. Pure.
 *
 * @param databases - The config's databases, by name, each with its `schemas`.
 * @param only - The one database `--db` names; left out for every database.
 * @returns The databases in the config's order; a name the config lacks is left out (the command
 * refuses it before).
 */
export function databaseSchemasOf(
  databases: Readonly<Record<string, { schemas: readonly string[] }>>,
  only?: string
): DatabaseSchemas[] {
  return Object.entries(databases)
    .filter(([name]) => only === undefined || name === only)
    .map(([name, { schemas }]) => ({ name, schemas }));
}

// Whether two lists name the same schemas: as sets, so the order, which is only how a row is shown,
// and a name listed twice (the config refuses it) say nothing
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.every((name) => b.includes(name)) && b.every((name) => a.includes(name));
}

// Said when the databases' lists differ: what is wrong, each database with its list, and the way
// out; the one sentence a script reads carries them too
function disagreement(databases: readonly DatabaseSchemas[]): ReviewWrongCall {
  const summary = say`${asPath(CONFIG_FILE)} lists different schemas for the databases a review replays on one throwaway database`;
  const next = say`replay one database with ${asCommand('--db <name>')}.`;
  const listed = databases.map(({ name, schemas }) => `${name}: ${schemas.join(', ')}`).join('; ');
  return {
    problem: {
      summary,
      fields: databases.map(({ name, schemas }) => ({
        label: name,
        value: commaWords(schemas.map((schema) => asName(schema)))
      })),
      messages: [`${withFullStop(`${plain(summary)} (${listed})`)} Next: ${plain(next)}`],
      see: CONFIG_PROBLEM_DOCS
    },
    next
  };
}

/**
 * Says that a review needs the project's config, as the wrong call it is: with no list of schemas
 * to compare there is nothing to review, and the config holds it (a config with no `databases` is
 * a config with problems, which every command says as such).
 *
 * @returns The problem, which links the config's page, and the one next step: `bfloo init`.
 */
export function needsConfig(): ReviewWrongCall {
  const summary = say`${asCommand('bfloo review')} needs ${asPath(CONFIG_FILE)}: it says which schemas to compare`;
  const next = say`${asCommand('bfloo init')} writes one.`;
  return {
    problem: {
      summary,
      messages: [`${withFullStop(plain(summary))} Next: ${plain(next)}`],
      kind: 'no_project',
      see: CONFIG_PROBLEM_DOCS
    },
    next
  };
}

/**
 * Chooses the schemas a review compares: the `schemas` of the databases it replays (every database
 * of the project, or the one `--db` names), which must name the same schemas, compared as sets. A
 * review replays one throwaway database, so one list serves every database; lists that differ are
 * a wrong call naming each database and its list, and `--db <name>` is the way out. Pure.
 *
 * @param databases - The databases the review replays, in the config's order, each with its list;
 * at least one, as a sound config has and `--db` is refused before for a name it lacks.
 * @returns The list the replay compares, the first database's as written; or the wrong call of
 * lists that differ ({@link ReviewWrongCall}).
 * @throws {Error} When no database is given: a bug, as the command asks for the databases of a
 * sound config.
 */
export function chooseReviewSchemas(
  databases: readonly DatabaseSchemas[]
): { schemas: readonly string[] } | ReviewWrongCall {
  // 1. The first database's list is the one the others must name too; none is a bug, not a call
  // that went wrong, and an empty list would read as "none of the schemas is found"
  const [first] = databases;
  if (first === undefined) {
    throw new Error('A review reached its schemas with no database.');
  }

  // 2. A database whose list names other schemas makes the call wrong
  if (databases.some(({ schemas }) => !sameSet(schemas, first.schemas))) {
    return disagreement(databases);
  }
  return { schemas: first.schemas };
}
