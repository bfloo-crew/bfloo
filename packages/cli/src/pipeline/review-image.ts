// Which Docker image the throwaway database of a run is started from, chosen once and pure (as of
// 2026-11-28): the option, else the config's `image` keys, which must agree, else nothing, so the
// pinned image of the major is started (`replayImageOf`)

import { asCommand, asName, asPath, say } from '@bfloo/words';

import { CONFIG_FILE } from '../project/constants.ts';
import { disagreeingKeysCall, type ReviewWrongCall } from './review-major.ts';

/** One database a review replays, as the image its config key names. */
export interface DatabaseImage {
  /** The database's name in the config. */
  name: string;
  /** Its `image`; left out when the database has no key, so it has no say. */
  image?: string;
}

/**
 * What a run is told of the throwaway's image, and why: the option, the config's keys, or nothing.
 */
export type ChosenImage =
  | {
      /** Which source it is: the option, `--engine-image`. */
      found: 'option';
      /** The image the option gave. */
      image: string;
    }
  | {
      /** Which source it is: the `image` of the config's databases. */
      found: 'config';
      /** The image every database that sets one names. */
      image: string;
      /** The databases whose `image` it is, in the config's order. */
      databases: readonly string[];
    }
  | {
      /** Which source it is: none, the pinned image of the major is started. */
      found: 'none';
    };

/**
 * Reads the `image` of the databases a run replays: every database of the project, or the one
 * `--db` names. Pure.
 *
 * @param databases - The config's databases, by name, each with its `image` if it has one (the
 * config's schema holds it to text with no whitespace).
 * @param only - The one database `--db` names; left out for every database.
 * @returns The databases in the config's order, each with its image when it has a key; a name the
 * config lacks is left out (the command refuses it before).
 */
export function databaseImagesOf(
  databases: Readonly<Record<string, { image?: string | undefined }>>,
  only?: string
): DatabaseImage[] {
  return Object.entries(databases)
    .filter(([name]) => only === undefined || name === only)
    .map(([name, { image }]) => ({ name, ...(image === undefined ? {} : { image }) }));
}

// Said when the databases' keys disagree: what is wrong, with each database and its image, and
// both ways out
function disagreement(keys: readonly (DatabaseImage & { image: string })[]): ReviewWrongCall {
  return disagreeingKeysCall({
    summary: say`${asPath(CONFIG_FILE)} names different images for the databases a review replays on one throwaway database`,
    fields: keys.map(({ name, image }) => ({ label: name, value: say`${asName(image)}` })),
    listed: keys.map(({ name, image }) => `${name} ${image}`).join(', '),
    next: say`replay one database with ${asCommand('--db <name>')}, or say the image with ${asCommand('--engine-image')}.`
  });
}

/**
 * Chooses the image the throwaway database is started from, in this order:
 *
 * 1. the option, `--engine-image`;
 * 2. the `image` of the databases the run replays (every database of the project, or the one
 *    `--db` names): a database without the key has no say, and the keys that are set must agree,
 *    else the review is a wrong call naming each database and its image with both ways out;
 * 3. nothing: the pinned image of the major is started.
 *
 * It says no major: `chooseReviewMajor` does, and the run checks the throwaway's own major as it
 * does for any image. Pure.
 *
 * @param input - What the run has.
 * @param input.option - The image `--engine-image` gave; left out when it was not given.
 * @param input.databases - The databases the run replays, in the config's order, each with its key
 * if it has one (`databaseImagesOf`); a gate gives its target's database alone.
 * @returns The image chosen and why ({@link ChosenImage}); or the wrong call of keys that do not
 * agree ({@link ReviewWrongCall}).
 */
export function chooseReviewImage(input: {
  option?: string;
  databases: readonly DatabaseImage[];
}): ChosenImage | ReviewWrongCall {
  // 1. The option wins over everything
  if (input.option !== undefined) {
    return { found: 'option', image: input.option };
  }

  // 2. The keys that are set must agree, each database one vote
  const keys = input.databases.flatMap(({ name, image }) =>
    image === undefined ? [] : [{ name, image }]
  );
  const [first] = keys;
  if (first === undefined) {
    // 3. Nothing said: the pinned image is started
    return { found: 'none' };
  }
  if (keys.some(({ image }) => image !== first.image)) {
    return disagreement(keys);
  }
  return { found: 'config', image: first.image, databases: keys.map(({ name }) => name) };
}
