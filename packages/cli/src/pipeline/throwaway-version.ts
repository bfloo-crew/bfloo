// Whether the throwaway database runs the PostgreSQL major the replay is expected to run on, said
// as a problem of the run when it doesn't (as of 2026-11-25): the replay follows the major of the
// database it stands for, so a throwaway of another major would be judged by rules measured on
// that other one without anyone knowing

import { majorOf, type ServerFacts } from '@bfloo/database/connection/session';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import {
  asCommand,
  asKey,
  asName,
  asPath,
  asVariable,
  joinedWords,
  say,
  type Words
} from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { SUPPORTED_VERSIONS } from '../variables/constants.ts';
import { versionRangeWords } from '../variables/version-range.ts';
import { DATABASE_VARIABLE } from './constants.ts';
import { postgresMajorOf } from './expected-major.ts';
import type { ExpectedMajor, RunProblem } from './types.ts';

/**
 * Where the throwaway came from, which the problem names the way to change: bfloo started it, or
 * it was given.
 */
export type ThrowawaySource =
  | {
      /** Which source it is: a container bfloo started with Docker. */
      found: 'started';
      /** The image it was started from. */
      image: string;
      /**
       * Who chose the image (as of 2026-11-28), which tells the way to change it: `option`,
       * `--engine-image`; `config`, the `image` key of `bfloo/config.yaml`; `pinned`, the image
       * bfloo pins for the major.
       */
      from: 'option' | 'config' | 'pinned';
    }
  | {
      /** Which source it is: the address in `BFLOO_REPLAY_DATABASE_URL`. */
      found: 'given';
    };

/**
 * Why the major is the one expected, as the sentence's end (as of 2026-11-25): the database a gate
 * checks runs it, a review was asked for it with `--engine-version`, the config says it for the
 * databases named, the database given runs it, or nothing said otherwise.
 *
 * @param expected - The major a replay is expected to run on, and why.
 * @returns The words: `production runs PostgreSQL 17`, `you asked for PostgreSQL 17`,
 * `bfloo/config.yaml says PostgreSQL 17 for main`, `the database in BFLOO_REPLAY_DATABASE_URL
 * runs PostgreSQL 17` or `bfloo replays on PostgreSQL 16 unless told otherwise`.
 */
export function becauseWords(expected: ExpectedMajor): Words {
  const { major, because } = expected;
  // No `default` clause, so a cause added to `MajorCause` fails to compile until it is said here
  switch (because.found) {
    case 'database':
      return say`${asName(because.environment)} runs PostgreSQL ${String(major)}`;
    case 'default':
      return say`bfloo replays on PostgreSQL ${String(major)} unless told otherwise`;
    case 'option':
      return say`you asked for PostgreSQL ${String(major)}`;
    case 'config':
      return say`${asPath(CONFIG_FILE)} says PostgreSQL ${String(major)} for ${joinedWords(because.databases.map((name) => asName(name)))}`;
    case 'given':
      return say`the database in ${asVariable(DATABASE_VARIABLE)} runs PostgreSQL ${String(major)}`;
  }
}

/**
 * Reads the major a throwaway database given by a person runs, when nothing else named one, as
 * the major the replay follows (`ReplayExpectation`, as of 2026-11-25): a team that gives a
 * database of a major has said which. The range check is `postgresMajorOf`'s, which
 * answers for the majors bfloo has an image for alone (`versionProblem` refuses a target or a
 * `ping` on a version it does not work with).
 *
 * @param server - What the throwaway said of itself (`readServer`).
 * @param settings - How it is reached, for its address in the problem.
 * @returns The expected major, because the database runs it; or the problem of a version bfloo
 * has no image for, `the throwaway database is PostgreSQL 14.12, and bfloo works with PostgreSQL
 * 15 to 18`, with its address and what to give instead.
 */
export function followedMajor(
  server: ServerFacts,
  settings: Settings
): { expected: ExpectedMajor } | { problem: RunProblem } {
  // 1. A major inside the range, which has an image (`POSTGRES_IMAGES` holds every major of it):
  // `postgresMajorOf` answers only for the range's own majors
  const major = postgresMajorOf(majorOf(server));
  if (major !== undefined) {
    return { expected: { major, because: { found: 'given' } } };
  }

  // 2. Any other: said as the mismatch is, with where it runs and what to do
  const works = versionRangeWords(SUPPORTED_VERSIONS);
  return {
    problem: {
      what: say`the throwaway database is PostgreSQL ${server.version}, and bfloo works with PostgreSQL ${works}`,
      fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
      next: say`give a PostgreSQL ${works} database in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`
    }
  };
}

/**
 * Says that the throwaway database runs another PostgreSQL major than the replay is expected to
 * run on, as a problem of the run: `the throwaway database is PostgreSQL 16, and production runs
 * PostgreSQL 17` for a gate, `the throwaway database is PostgreSQL 18, and bfloo replays on
 * PostgreSQL 16 unless told otherwise` for the default, the image when bfloo started it, or its
 * address (`host:port/database`, never the user or the password) when it was given, and what to
 * change. For an image of a major bfloo works with, where nothing said a major (the default), the
 * next step also offers the option that replays on that major, first: `say
 * --engine-version 18 to replay on it, use a PostgreSQL 16 image with --engine-image, or
 * leave the option out and bfloo starts one.` (as of 2026-11-27). An image the config named
 * (`from: 'config'`) has no option to leave out: the next step says to write `version: 18` beside
 * `image`, or to change the `image`, and the problem links the config's page (as of 2026-11-28).
 * The one check of the major;
 * the range of the versions bfloo works with is `versionProblem`'s, for targets and `ping`.
 *
 * @param server - What the throwaway said of itself (`readServer`).
 * @param settings - How it is reached, for the address of a given one.
 * @param source - Where the throwaway came from ({@link ThrowawaySource}).
 * @param expected - The major it must run, and why ({@link ExpectedMajor}).
 * @returns The problem; `undefined` for a server of the expected major.
 */
export function throwawayVersionProblem(
  server: ServerFacts,
  settings: Settings,
  source: ThrowawaySource,
  expected: ExpectedMajor
): RunProblem | undefined {
  // 1. The expected major is no problem
  const major = majorOf(server);
  if (major === expected.major) {
    return undefined;
  }

  // 2. The major the server runs, and the one expected with its cause, as a person says them
  const what = say`the throwaway database is PostgreSQL ${String(major)}, and ${becauseWords(expected)}`;

  // 3. Where it came from, and the way to change that; a major the config said links the page
  // that tells the key
  const wanted = String(expected.major);
  const fromConfig = source.found === 'started' && source.from === 'config';
  const see = expected.because.found === 'config' || fromConfig ? { see: CONFIG_PROBLEM_DOCS } : {};
  if (source.found === 'started') {
    // An image of a major bfloo works with, where nothing said a major, most likely means to
    // replay on it: the first way out says that (as of 2026-11-27); any other cause already said
    // a major, and an image of a major bfloo has no pinned image for has no such way
    const meant = expected.because.found === 'default' ? postgresMajorOf(major) : undefined;
    // The image the config named is changed in the config (or beside it, `version`); one the
    // option gave is given again or left out (as of 2026-11-28)
    const images = fromConfig
      ? say`change ${asKey('image')} in ${asPath(CONFIG_FILE)} to one of PostgreSQL ${wanted}, or give one with ${asCommand('--engine-image')}.`
      : say`use a PostgreSQL ${wanted} image with ${asCommand('--engine-image')}, or leave the option out and bfloo starts one.`;
    const versionKey =
      fromConfig && meant !== undefined
        ? say`write ${asKey(`version: ${meant}`)} beside ${asKey('image')} in ${asPath(CONFIG_FILE)}, `
        : [];
    return {
      what,
      fields: [{ label: 'image', value: [source.image] }],
      next:
        meant === undefined
          ? images
          : say`say ${asCommand(`--engine-version ${meant}`)} to replay on it, ${versionKey}${images}`,
      ...see
    };
  }
  return {
    what,
    fields: [{ label: 'address', value: [`${placeOf(settings)}/${settings.database}`] }],
    next: say`give a PostgreSQL ${wanted} database in ${asVariable(DATABASE_VARIABLE)}, or leave it unset so bfloo starts one.`,
    ...see
  };
}
