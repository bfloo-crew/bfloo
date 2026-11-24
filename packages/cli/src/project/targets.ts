// Which of the config's databases a command covers: every one in every environment, or those
// `--env` and `--db` name, a name the config doesn't have refused with the one it likely meant

import type { z } from 'zod';

import { asCommand, asName, asPath, asTyped, joinedWords, say, type Words } from '@bfloo/words';

import type { Config_Schema } from '../config/schema/file.ts';
import { nearest } from '../lib/utils/nearest.ts';
import { CONFIG_FILE } from './constants.ts';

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
  /** What is wrong, one sentence with no full stop, ending with the name it likely meant. */
  problem: Words;
  /**
   * Every name there is, for a person to pick from, when none is near the one refused: what they
   * are (`environments` or `databases`) and the names, listed. Left out when a name is meant, or
   * there is none to list.
   */
  known?: KnownNames;
}

/** Every name the config has of one kind, for a person to pick from. */
export interface KnownNames {
  /** What they are: `environments` or `databases`. */
  label: string;
  /** The names, listed as a sentence lists them, each a name. */
  names: Words;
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
 * with the name it likely meant ({@link nearest}), or else every name there is; an empty name is
 * refused as the option needing one (`--env needs a name`), with every name there is.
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
      ...unknownName(
        say`environment ${asTyped(asName(environment))}`,
        environment,
        environments,
        'environments',
        '--env'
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
  const where = environment === undefined ? '' : say` in ${asName(environment)}`;
  return {
    kind: 'unknown_database',
    ...unknownName(
      say`database ${asTyped(asName(database))}${where}`,
      database,
      names,
      'databases',
      '--db'
    )
  };
}

// A name the config doesn't have, said with the one it likely meant, or else with every name there
// is to pick from; an empty one is no name at all, said as the option needing one
function unknownName(
  what: Words,
  name: string,
  known: readonly string[],
  label: string,
  flag: string
): Pick<UnknownTarget, 'problem' | 'known'> {
  const meant = nearest(name, known);
  const problem =
    name === '' ? say`${asCommand(flag)} needs a name` : say`${asPath(CONFIG_FILE)} has no ${what}`;
  if (meant !== undefined && name !== '') {
    return { problem: say`${problem}. Did you mean ${asName(meant)}?` };
  }
  return known.length === 0
    ? { problem }
    : { problem, known: { label, names: joinedWords(known.map(asName)) } };
}
