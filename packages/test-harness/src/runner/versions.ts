// Test only: which PostgreSQL majors a run of the test script (run.ts) takes, and what each pass
// over a major runs: the primary major's pass takes every selected spec file, every other major's
// takes only the files that hold a suite declared `versions: 'every'` and, in them, only the tests
// of its version, all worked out before the script builds or starts anything

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  POSTGRES_MAJORS,
  type PostgresMajor,
  postgresMajorOf,
  PRIMARY_MAJOR,
  versionPatternOf,
  VERSIONS_VARIABLE
} from '../harness-env.ts';
import { type Lanes, picksTestsByName } from './plan.ts';

/** The majors a run takes, and whether the run took them for want of a say. */
export interface VersionChoice {
  /** The majors, in the order of {@link POSTGRES_MAJORS}. */
  majors: readonly PostgresMajor[];
  /**
   * `true` when the run took only the primary major because it was given a path filter or a test
   * name pattern and {@link VERSIONS_VARIABLE} was unset or empty: the one case the script says so.
   */
  defaulted: boolean;
}

/** One pass of the test script: a server of one major, and the spec files run against it. */
export interface Pass {
  /** The major the pass's server runs. */
  major: PostgresMajor;
  /** The spec files it runs, by lane: the container lane's are always empty but the primary's. */
  files: Lanes;
}

// What `all` stands for in the variable, besides the majors' own numbers
const ALL = 'all';

// What a declaration of a suite that runs on every major reads as, in a spec file's text. Loose on
// purpose, so a file is never missed (a needless pass only costs time): spaces around the colon,
// either quote or a backtick
const EVERY_SUITE = /versions\s*:\s*['"`]every['"`]/;

/**
 * Chooses the majors a run takes. A whole run (no path filter and no test name pattern among the
 * person's arguments) takes all of {@link POSTGRES_MAJORS}; a run given a path filter or a pattern,
 * which is how one works on a spec, takes the primary major only. {@link VERSIONS_VARIABLE},
 * when set, overrides both: `all`, or one major. An empty value is read as unset, as a shell user
 * who writes `VAR=` means it.
 *
 * @param value - What {@link VERSIONS_VARIABLE} holds, or `undefined` when it is unset (an empty
 * text counts as unset).
 * @param filters - The person's path filters, as `splitArguments` gives them.
 * @param flags - The person's flags, as `splitArguments` gives them.
 * @returns The `majors` and whether the run `defaulted` to the primary one, or the `problem` in
 * words when the variable holds anything but `all` or one major, which refuses the run before
 * anything starts.
 */
export function versionsOf(
  value: string | undefined,
  filters: readonly string[],
  flags: readonly string[]
): VersionChoice | { problem: string } {
  // 1. Unset, or empty: a whole run takes every major, a run for one spec the primary only
  if (value === undefined || value === '') {
    const whole = filters.length === 0 && !picksTestsByName(flags);
    return whole
      ? { majors: [...POSTGRES_MAJORS], defaulted: false }
      : { majors: [PRIMARY_MAJOR], defaulted: true };
  }

  // 2. Set: `all`, one major's number as plain text, or a refusal that quotes what was found
  if (value === ALL) {
    return { majors: [...POSTGRES_MAJORS], defaulted: false };
  }
  const major = postgresMajorOf(value);
  return major === undefined
    ? {
        problem: `${VERSIONS_VARIABLE} must be ${[ALL, ...POSTGRES_MAJORS].join(', ')}: it holds ${JSON.stringify(value)}.`
      }
    : { majors: [major], defaulted: false };
}

/**
 * Words what a run that took the primary major only says before its lanes.
 *
 * @returns One line, which names the variable that takes the four.
 */
export function primaryOnlyNote(): string {
  return `PostgreSQL ${PRIMARY_MAJOR} only, as the run is given a path or -t: ${VERSIONS_VARIABLE}=${ALL} for the four.`;
}

// The flags that carry a test name pattern, with the value as the next argument
const PATTERN_FLAGS = ['-t', '--test-name-pattern'];

/**
 * Builds the flags of a pass's `bun test` commands. The primary major's pass takes the person's
 * flags as given. Any other major's pass runs only the tests of the suites whose title ends with
 * its version ({@link versionPatternOf}), so the plain tests and server-less suites of a file that
 * holds a suite for every major don't run again: it adds a test name pattern for the version.
 * Where the person gave one too (`-t x`, `-t=x`, `--test-name-pattern x`,
 * `--test-name-pattern=x`), it is replaced by a single pattern that needs both,
 * `^(?=[\s\S]*<version>)(?=[\s\S]*?(?:<the person's>))`, as Bun takes one pattern and matches it
 * against a test's full name, its suites' titles included.
 *
 * @param flags - The person's flags, as `splitArguments` gives them.
 * @param major - The major of the pass.
 * @returns The flags the pass's commands take.
 */
export function flagsOfPass(flags: readonly string[], major: PostgresMajor): string[] {
  // 1. The primary major's pass: the flags as given
  if (major === PRIMARY_MAJOR) {
    return [...flags];
  }

  // 2. Another major's pass: the version's pattern, joined to the person's where there is one
  const version = versionPatternOf(major);
  const combined = (given: string) => `^(?=[\\s\\S]*${version})(?=[\\s\\S]*?(?:${given}))`;
  const result: string[] = [];
  let given = false;
  for (let index = 0; index < flags.length; index += 1) {
    const flag = flags[index] ?? '';
    const next = flags[index + 1];
    const joined = PATTERN_FLAGS.find((name) => flag.startsWith(`${name}=`));
    if (joined !== undefined) {
      // The pattern after an `=`
      result.push(`${joined}=${combined(flag.slice(joined.length + 1))}`);
      given = true;
    } else if (PATTERN_FLAGS.includes(flag) && next !== undefined) {
      // The pattern as the next argument, which is taken with its flag
      result.push(flag, combined(next));
      index += 1;
      given = true;
    } else {
      // Any other flag, as given
      result.push(flag);
    }
  }
  return given ? result : [...result, `--test-name-pattern=${version}`];
}

/**
 * Says whether a file's text declares a suite that runs on every major: it names `describePostgres`
 * and holds `versions: 'every'` (a loose reading, so a file is never missed).
 *
 * @param text - The file's text.
 * @returns `true` when it does.
 */
export function holdsEverySuite(text: string): boolean {
  return text.includes('describePostgres') && EVERY_SUITE.test(text);
}

/**
 * Picks, from spec files, those that hold a suite declared for every major.
 *
 * @param folder - The package's folder.
 * @param files - Spec files, relative to the folder, as `findSpecFiles` gives them.
 * @returns The files that hold one, in their order.
 */
export function findEverySpecs(folder: string, files: readonly string[]): string[] {
  return files.filter((file) => holdsEverySuite(readFileSync(join(folder, file), 'utf8')));
}

/**
 * Words what is wrong with a suite for every major declared outside a spec file (in a
 * `*.fixtures.ts` file or one in `src/test/`): the script finds the files for the other majors'
 * passes by their spec files alone, so such a suite would run on the primary major only.
 *
 * @param files - The files that import `describePostgres`, are no spec, and hold
 * `versions: 'every'`, relative to the package's folder.
 * @returns The message, naming the files.
 */
export function everyOutsideProblem(files: readonly string[]): string {
  return `A suite for every PostgreSQL major is declared in its spec file, not in ${files.join(', ')}: the test script finds the files for the other majors' passes by their spec files.`;
}

/**
 * Words what is wrong with a suite for every major declared in a `*.docker.spec.ts` file: only the
 * quick lane runs on the other majors, so such a suite would run on the primary major only.
 *
 * @param files - The container-lane spec files that hold `versions: 'every'`, relative to the
 * package's folder.
 * @returns The message, naming the files.
 */
export function everyInContainerLaneProblem(files: readonly string[]): string {
  return `A suite for every PostgreSQL major cannot be declared in a *.docker.spec.ts file: only the quick lane runs on the other majors: ${files.join(', ')}`;
}

/**
 * Words the suites that wait to run on every major, which the test script lists once at the end of
 * a run, apart from the suites skipped for want of Docker.
 *
 * @param lines - What `describePostgres` logged for them, one `<spec file> > <suite>: <TODO text>`
 * per line, a suite once for each pass that skipped it.
 * @returns The list, a heading and a line for each suite, once, in the order first logged.
 */
export function waitingReport(lines: readonly string[]): string {
  // The suites once each, as every pass that skipped one logged it again
  const suites = [...new Set(lines)];
  const counted = `${suites.length} PostgreSQL ${suites.length === 1 ? 'suite waits' : 'suites wait'}`;
  return [
    `${counted} to run on every major (they run on PostgreSQL ${PRIMARY_MAJOR} only):`,
    ...suites.map((suite) => `  ${suite}`)
  ].join('\n');
}

/**
 * Works out the passes of a run: for each major, the spec files it runs. The primary major's pass
 * takes every selected file, in both lanes, as a run on one server always did. Every other
 * major's takes only the quick-lane files that hold a suite for every major (and, there, only the
 * tests of its version: {@link flagsOfPass}). A pass with no file is left out, so the script
 * starts nothing for it.
 *
 * @param majors - The majors the run takes, as {@link versionsOf} gives them.
 * @param selected - The spec files the person's filters select, by lane.
 * @param every - The spec files that hold a suite for every major, as {@link findEverySpecs} gives
 * them.
 * @returns The passes: the primary major's first, when the run takes it, then the others in the
 * order of `majors`.
 */
export function planPasses(
  majors: readonly PostgresMajor[],
  selected: Lanes,
  every: readonly string[]
): Pass[] {
  // The primary major first, as its pass is the one that runs everything, then the rest in order
  const ordered = [
    ...majors.filter((major) => major === PRIMARY_MAJOR),
    ...majors.filter((major) => major !== PRIMARY_MAJOR)
  ];
  return ordered
    .map((major) => ({
      major,
      files:
        major === PRIMARY_MAJOR
          ? { quick: selected.quick, container: selected.container }
          : { quick: selected.quick.filter((file) => every.includes(file)), container: [] }
    }))
    .filter(({ files }) => files.quick.length + files.container.length > 0);
}

/**
 * Counts the spec files a run's passes run, a file once for each pass it is in.
 *
 * @param passes - The passes, as {@link planPasses} gives them.
 * @returns The count, which `verify` counts the files done against.
 */
export function countFiles(passes: readonly Pass[]): number {
  return passes.reduce((sum, { files }) => sum + files.quick.length + files.container.length, 0);
}

/**
 * Names a lane of a pass: the lane's own name for the primary major's, which a run on one server
 * always called it, and the major after it for any other.
 *
 * @param lane - The lane's name, such as `Quick lane`.
 * @param major - The pass's major.
 * @returns `Quick lane`, or `Quick lane, PostgreSQL 17`.
 */
export function laneOfPass(lane: string, major: PostgresMajor): string {
  return major === PRIMARY_MAJOR ? lane : `${lane}, PostgreSQL ${major}`;
}
