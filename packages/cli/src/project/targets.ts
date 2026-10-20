// Which of the config's databases a command covers: every one in every environment, or those
// `--env` and `--db` name, a name the config doesn't have refused with the one it likely meant

import type { z } from 'zod';

import type { Config_Schema } from '../config/schema/file.ts';
import { nearest } from '../lib/utils/nearest.ts';
import { asKey, listedKeys, say, type Words } from '../lib/utils/words.ts';

/** One environment a command covers: its name, and its databases, in the config's order. */
export interface Target {
  /** The environment's name. */
  environment: string;
  /** The databases covered in it, by the names its `connections` give them. */
  databases: string[];
}

/** A name `--env` or `--db` gives that the config doesn't have: a wrong call. */
export interface UnknownTarget {
  /** Which option named it: `unknown_environment` or `unknown_database`, as `--json` says it. */
  kind: 'unknown_environment' | 'unknown_database';
  /** What to say, with the name it likely meant, or else every name there is, each a key. */
  problem: Words;
}

/**
 * Chooses the databases a command covers, in the config's order:
 *
 * | Asked                     | Covers                                              |
 * | ------------------------- | --------------------------------------------------- |
 * | Nothing                   | Every database of every environment                 |
 * | An environment            | Every database of that environment                  |
 * | A database                | That database, in every environment that lists it   |
 * | Both                      | That database, in that environment                  |
 *
 * An environment the config doesn't have, or a database no covered environment lists, is refused
 * with the name it likely meant ({@link nearest}), or else every name there is.
 *
 * @param config - The project's config.
 * @param asked - The environment `--env` names and the database `--db` names; each left out when
 * not given.
 * @returns Each environment covered, with its databases; or the name refused.
 */
export function targetsOf(
  config: z.infer<typeof Config_Schema>,
  asked: { environment?: string; database?: string }
): { targets: Target[] } | UnknownTarget {
  // 1. The environments: every one, or the one asked for, if the config has it
  const environments = Object.keys(config.environments);
  const { environment, database } = asked;
  if (environment !== undefined && !environments.includes(environment)) {
    return {
      kind: 'unknown_environment',
      problem: unknownName(
        say`environment '${asKey(environment)}'`,
        environment,
        environments,
        'environments'
      )
    };
  }
  const covered = environment === undefined ? environments : [environment];

  // 2. Each environment's databases, by the names its connections give them
  const listing = covered.map((name) => ({
    environment: name,
    databases: Object.keys(config.environments[name]?.connections ?? {})
  }));
  if (database === undefined) {
    return { targets: listing };
  }

  // 3. A database asked for: the environments that list it, or the name refused, said with the
  // environment it was looked for in when one was asked
  const targets = listing
    .filter(({ databases }) => databases.includes(database))
    .map(({ environment: name }) => ({ environment: name, databases: [database] }));
  if (targets.length > 0) {
    return { targets };
  }
  const names = [...new Set(listing.flatMap(({ databases }) => databases))];
  const where = environment === undefined ? '' : say` in ${asKey(environment)}`;
  return {
    kind: 'unknown_database',
    problem: unknownName(say`database '${asKey(database)}'${where}`, database, names, 'databases')
  };
}

// A name the config doesn't have, said with the one it likely meant, or else every name there is
function unknownName(what: Words, name: string, known: readonly string[], plural: string): Words {
  const meant = nearest(name, known);
  return meant === undefined
    ? say`Unknown ${what}: the ${plural} are ${listedKeys(known)}.`
    : say`Unknown ${what}: did you mean '${asKey(meant)}'?`;
}
