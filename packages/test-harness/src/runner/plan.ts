// Test only: what the test script (run.ts) decides, apart from the running it does: which spec files
// there are, which of two lanes each runs in, what its `bun test` commands are and how many workers
// the quick lane gets; and the facts the playground script (playground.ts) shares with it: the
// Dockerfile that pins the images, the labels, the binary's path

import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { WORKERS_VARIABLE } from '../harness-env.ts';

/** The harness package's own folder. */
export const HARNESS_FOLDER = join(import.meta.dirname, '..', '..');

/** The file that names the PostgreSQL images the specs run against, pinned by digest. */
export const POSTGRES_DOCKERFILE = join(HARNESS_FOLDER, 'postgres.Dockerfile');

/**
 * How long a test may run before Bun fails it, in milliseconds (as of 2026-11-12): above the 15
 * seconds a program a test runs may take (`RunOptions.timeout`), with room to spare, so a program
 * that hangs fails with its own message before Bun's. Measured again on 2026-11-21 with the quick
 * lane running a spec file on every core: no quick-lane test took more than 2.1 s (the review and
 * gate command specs' at most 1.2 s), so the limit has room even on a loaded machine. A test that
 * needs longer, such as the container lane's runs of Docker, sets a limit of its own.
 */
export const TEST_TIME_LIMIT = 20_000;

/** The label on every PostgreSQL container the test script starts, its value the run's name. */
export const RUN_LABEL = 'bfloo-test.run';

/**
 * The label on every playground's container, its value the playground's name: a key apart from
 * {@link RUN_LABEL}'s, so a test run's sweep never removes one.
 */
export const PLAYGROUND_LABEL = 'bfloo-playground.name';

/**
 * What ends the name of a spec file that starts Docker containers of its own, which runs in the
 * container lane: `x.docker.spec.ts`.
 */
export const CONTAINER_SPEC_SUFFIX = '.docker.spec.ts';

/** The spec files of one run, split by the lane each runs in. */
export interface Lanes {
  /** The files that start no container, run together by several workers, in order. */
  quick: string[];
  /** The files named `*.docker.spec.ts`, run after the quick lane, one at a time, in order. */
  container: string[];
}

/**
 * The flags of `bun test` that take their value as the next argument when written without `=`
 * (`--test-name-pattern foo`, `-t foo`), as of Bun 1.5.0 (2026-12-29): an argument after one of
 * these is its value, not a path filter. A flag whose value is optional (`--bail`, `--parallel`,
 * `--changed`, `--isolate`, `--globals`) takes it only with `=`. A spec holds the list to the options `bun test --help`
 * shows (`plan.integration.spec.ts`).
 */
export const FLAGS_WITH_VALUE = new Set([
  '--timeout',
  '--rerun-each',
  '--retry',
  '--seed',
  '--coverage-reporter',
  '--coverage-dir',
  '--test-name-pattern',
  '-t',
  '--reporter',
  '--reporter-outfile',
  '--reporter-junit-suites',
  '--max-concurrency',
  '--path-ignore-patterns',
  '--parallel-delay',
  '--files-from',
  '--shard',
  '--timings',
  '--environment',
  '--preload',
  '-r',
  '--config',
  '-c',
  '--cwd',
  '--env-file',
  '--define',
  '-d',
  '--loader',
  '-l',
  '--conditions',
  '--tsconfig-override'
]);

/**
 * Says whether the person's flags pick tests by name (`-t`, `--test-name-pattern`, with a separate
 * value or after an `=`): such a pattern usually matches in one lane only, and the other lane then
 * finds no test, which Bun counts as a failure unless told otherwise.
 *
 * @param flags - The person's flags, as {@link splitArguments} gives them.
 * @returns `true` when one of them is a test name pattern.
 */
export function picksTestsByName(flags: readonly string[]): boolean {
  return flags.some(
    (flag) =>
      flag === '-t' ||
      flag === '--test-name-pattern' ||
      flag.startsWith('-t=') ||
      flag.startsWith('--test-name-pattern=')
  );
}

/**
 * Says what is wrong with a `--parallel` flag among the person's flags: the harness sets the
 * quick lane's workers itself (`BFLOO_TEST_WORKERS`) and runs the container lane one file at a
 * time, so the person's `--parallel`, with or without a number, would reach both lanes and
 * parallelise the container lane.
 *
 * @param flags - The person's flags, as {@link splitArguments} gives them.
 * @returns The `problem` in words, or `undefined` when no flag is `--parallel`. `--parallel-delay`
 * is another flag and is left alone.
 */
export function parallelProblem(flags: readonly string[]): string | undefined {
  return flags.some((flag) => flag === '--parallel' || flag.startsWith('--parallel='))
    ? `--parallel is set by the harness: use ${WORKERS_VARIABLE} (the container lane always runs one file at a time).`
    : undefined;
}

/**
 * Says what is wrong with a `--reporter`, `--reporter-outfile` or `--reporter-junit-suites` flag
 * among the person's flags: the harness asks Bun for a JUnit report of every lane, written to a file
 * of its own, to read which tests failed, and Bun takes one format, one file and one shape of it, so
 * the person's would replace it or be replaced by it.
 *
 * @param flags - The person's flags, as {@link splitArguments} gives them.
 * @returns The `problem` in words, naming the first such flag (with or without a value after `=`),
 * or `undefined` when none is. A flag that only starts with the same letters is left alone.
 */
export function reporterProblem(flags: readonly string[]): string | undefined {
  // 1. The first flag that is one of the three, whatever follows an `=`
  const names = ['--reporter', '--reporter-outfile', '--reporter-junit-suites'];
  const found = flags.map((flag) => flag.split('=')[0] ?? '').find((name) => names.includes(name));

  // 2. Said in the words of `--parallel`'s refusal, as the harness sets this flag too
  return found === undefined
    ? undefined
    : `${found} is set by the harness: it asks Bun for a JUnit report of each lane, to tell which tests failed.`;
}

/**
 * Says what is wrong with a flag among the person's that would change which files a lane runs, or
 * how far apart they are kept: `--files-from`, whose files Bun would add to every lane, and
 * `--isolate` with a value, such as `--isolate=modules`, which shares more between files than the
 * harness's own `--isolate` does.
 *
 * @param flags - The person's flags, as {@link splitArguments} gives them.
 * @returns The `problem` in words, or `undefined` when no flag is one of these. A plain `--isolate`
 * changes nothing and is left alone.
 */
export function laneFlagProblem(flags: readonly string[]): string | undefined {
  // 1. Files of the person's own, which the script has to split into its lanes itself
  if (flags.some((flag) => flag === '--files-from' || flag.startsWith('--files-from='))) {
    return '--files-from would add its files to both lanes: give the files as paths instead.';
  }

  // 2. Another isolation than the harness's
  return flags.some((flag) => flag.startsWith('--isolate='))
    ? '--isolate is set by the harness: every spec file runs in a fresh process state.'
    : undefined;
}

/**
 * Builds the `bun test` command the test script runs for one lane: every file in a fresh process
 * state (`--isolate`), {@link TEST_TIME_LIMIT} for every test, no `.env` file read, the harness's
 * settings and its setup for every file, a JUnit report written to a file of its own, the person's
 * flags (such as `--test-name-pattern`), then the files as explicit `./` paths, so Bun runs these
 * and finds none of its own. When the flags pick tests by name ({@link picksTestsByName}), the
 * command also passes `--pass-with-no-tests`, so a lane the pattern matches nothing in passes: a
 * pattern that matches nothing in any lane then passes too (as of 2026-11-21).
 *
 * @param bun - The Bun executable to run.
 * @param files - The lane's spec files, relative to the package's folder, as {@link findSpecFiles}
 * gives them.
 * @param flags - The person's flags, as {@link splitArguments} gives them, with none that
 * {@link reporterProblem} or {@link laneFlagProblem} refuses.
 * @param report - The absolute path of the file Bun writes the lane's JUnit report to, beside its
 * console output.
 * @param workers - How many worker processes run the files together (`--parallel`); left out, the
 * files run one after another in one process.
 * @returns The command and its arguments.
 */
export function testCommand(
  bun: string,
  files: readonly string[],
  flags: readonly string[],
  report: string,
  workers?: number
): string[] {
  return [
    bun,
    'test',
    // The `--config=` form: written as `bun --config X test`, Bun runs no test at all and exits 0
    // (as of 2026-10-17)
    `--config=${join(HARNESS_FOLDER, 'bunfig.toml')}`,
    '--isolate',
    ...(workers === undefined ? [] : [`--parallel=${workers}`]),
    // The `--timeout=` flag: a `timeout` under `[test]` in bunfig.toml isn't read (Bun 1.4.4)
    `--timeout=${TEST_TIME_LIMIT}`,
    '--no-env-file',
    ...(picksTestsByName(flags) ? ['--pass-with-no-tests'] : []),
    '--preload',
    join(HARNESS_FOLDER, 'src', 'setup.ts'),
    // JUnit is the only report Bun writes to a file, and it comes with the console's output (as of
    // 2026-11-28, Bun 1.4.4)
    '--reporter=junit',
    `--reporter-outfile=${report}`,
    ...flags,
    ...files.map((file) => `./${file}`)
  ];
}

/**
 * Lists a package's spec files: every `*.spec.ts` under `src/`, which is all lint lets a spec be
 * (`bfloo/spec-name`), so it is the same set Bun finds when it looks for itself.
 *
 * @param folder - The package's folder.
 * @returns Their paths, relative to the folder with `/`, in order.
 */
export function findSpecFiles(folder: string): string[] {
  return [...new Glob('src/**/*.spec.ts').scanSync({ cwd: folder })]
    .map((path) => path.replaceAll('\\', '/'))
    .sort();
}

/**
 * Splits the arguments a person passed to the test script into the path filters that select spec
 * files and the flags `bun test` takes, a flag's separate value (`-t name`) kept with it.
 *
 * @param args - The arguments the person passed.
 * @returns The `filters`, and the `flags` in their order.
 */
export function splitArguments(args: readonly string[]): { filters: string[]; flags: string[] } {
  const filters: string[] = [];
  const flags: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    // A word that isn't a flag is a path filter
    const arg = args[at] ?? '';
    if (!arg.startsWith('-')) {
      filters.push(arg);
      continue;
    }

    // A flag, and its value when it takes one as the next argument
    flags.push(arg);
    const value = args[at + 1];
    if (value !== undefined && !arg.includes('=') && FLAGS_WITH_VALUE.has(arg)) {
      flags.push(value);
      at += 1;
    }
  }
  return { filters, flags };
}

/**
 * Picks the spec files the person's path filters select, by Bun's own rule: a filter is a
 * substring of a file's path, except one that starts with `./` or `/`, which names one file
 * exactly. No filter selects every file. An exact path that names a folder also selects the files
 * under it: it is not known whether Bun reads `./dir` as exact or as a prefix (not checked, as of
 * 2026-11-21), and this is right for either.
 *
 * @param files - Every spec file, as {@link findSpecFiles} gives them.
 * @param filters - The path filters, as {@link splitArguments} gives them.
 * @param folder - The package's folder, which an exact path is read against.
 * @returns The selected files, in their order.
 */
export function selectFiles(
  files: readonly string[],
  filters: readonly string[],
  folder: string
): string[] {
  // No filter: every file
  if (filters.length === 0) {
    return [...files];
  }

  // Each filter as `/` text, an exact one as the file's path under the folder it names
  const picks = filters.map((filter) => {
    const text = filter.replaceAll('\\', '/');
    const exact = text.startsWith('./') || isAbsolute(filter);
    return exact
      ? { exact: relative(folder, resolve(folder, filter)).replaceAll('\\', '/') }
      : { part: text };
  });

  // The files some filter picks
  return files.filter((file) =>
    picks.some((pick) =>
      'exact' in pick
        ? pick.exact === file || file.startsWith(`${pick.exact}/`)
        : file.includes(pick.part)
    )
  );
}

/**
 * Splits spec files into the two lanes, by name: a file named `*.docker.spec.ts` starts Docker
 * containers of its own and runs in the container lane; every other file runs in the quick lane.
 *
 * @param files - The spec files, relative to the package's folder.
 * @returns The files of each lane, in their order.
 */
export function lanesOf(files: readonly string[]): Lanes {
  return {
    quick: files.filter((file) => !file.endsWith(CONTAINER_SPEC_SUFFIX)),
    container: files.filter((file) => file.endsWith(CONTAINER_SPEC_SUFFIX))
  };
}

/**
 * Reads how many workers run the quick lane's files together: the number in
 * {@link WORKERS_VARIABLE}, or, when it is unset, as many as the machine has cores to give.
 *
 * @param value - What {@link WORKERS_VARIABLE} holds, or `undefined` when it is unset.
 * @param available - How many cores the machine offers, as `availableParallelism()` says.
 * @returns The `workers`, or the `problem` in words when the variable holds anything but a
 * positive whole number, which refuses the run before anything starts.
 */
export function workerCount(
  value: string | undefined,
  available: number
): { workers: number } | { problem: string } {
  // 1. Unset: one worker per core the machine offers
  if (value === undefined) {
    return { workers: available };
  }

  // 2. Set: a positive whole number of digits, or a refusal that quotes what was found
  const workers = /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(workers) && workers >= 1
    ? { workers }
    : {
        problem: `${WORKERS_VARIABLE} must be a positive whole number of workers, such as 4: it holds ${JSON.stringify(value)}.`
      };
}

/**
 * What ends the name of a spec file that runs the compiled binary: `x.binary.spec.ts`. It runs in
 * the quick lane.
 */
export const BINARY_SPEC_SUFFIX = '.binary.spec.ts';

/**
 * Says whether any of a run's planned spec files is a binary spec, which needs the compiled
 * binary: the script builds the binary only for a run that will run one.
 *
 * @param files - The spec files the run's passes run, relative to the package's folder.
 * @returns `true` when one is a binary spec.
 */
export function holdsBinarySpec(files: readonly string[]): boolean {
  return files.some((file) => file.endsWith(BINARY_SPEC_SUFFIX));
}

// A line that imports `describePostgres`, in one statement or across several lines. The names are
// matched as words, so a comment or a string that mentions the helper is not an import of it. A
// known limit: a line inside a template string that starts in column 0 with such an import would
// still match, and start a container no spec needs (as of 2026-11-21)
const DESCRIBE_POSTGRES_IMPORT =
  /^import\s+(?:type\s+)?\{[^}]*\bdescribePostgres\b[^}]*\}\s*from\s*['"][^'"]+['"]/m;

/**
 * Lists a package's test files that import `describePostgres`, which need the test script to
 * start PostgreSQL: its specs, its `*.fixtures.ts` files and the files in its `src/test/`. A file
 * that only mentions the name, in a string or a comment, is not one (as of 2026-11-21: a spec of
 * the lint rules holds code that calls it, and started a container for a package with no
 * PostgreSQL spec).
 *
 * @param folder - The package's folder.
 * @returns Their paths under `src/`, relative to the folder, in order.
 */
export function findPostgresSpecs(folder: string): string[] {
  // The test files under src/, then those whose text imports it, in order
  return [...new Glob('src/**/*.ts').scanSync({ cwd: folder })]
    .filter(
      (path) =>
        path.endsWith('.spec.ts') || path.endsWith('.fixtures.ts') || path.startsWith('src/test/')
    )
    .filter((path) => DESCRIBE_POSTGRES_IMPORT.test(readFileSync(join(folder, path), 'utf8')))
    .sort();
}

/**
 * Says whether the tests run in CI, as GitHub Actions and most other CI services tell by setting
 * `CI`, read the way `verify` reads it.
 *
 * @param env - The environment the test script runs in.
 * @returns `true` when `CI` is set to anything but an empty string, `0` or `false`.
 */
export function inCi(env: Record<string, string | undefined>): boolean {
  return !['', '0', 'false', undefined].includes(env.CI);
}

/**
 * Names a run of the test script, as the value of its container's {@link RUN_LABEL}: the machine
 * and the script's process.
 *
 * @param host - The machine's name.
 * @param pid - The test script's process.
 * @returns The name, `<host>/<pid>`.
 */
export function runName(host: string, pid: number): string {
  return `${host}/${pid}`;
}

/**
 * Picks the containers that runs of the test script left behind on this machine: those whose run
 * has ended, by a crash or a kill, without removing them. Another machine's runs, sharing a Docker,
 * and this machine's live ones keep theirs.
 *
 * @param containers - The containers carrying {@link RUN_LABEL}, each with its ID and the run's
 * name.
 * @param host - This machine's name.
 * @param isRunning - Says whether a process is running on this machine.
 * @returns The IDs of the containers to remove.
 */
export function leftovers(
  containers: readonly { id: string; run: string }[],
  host: string,
  isRunning: (pid: number) => boolean
): string[] {
  return containers
    .filter(({ run }) => {
      // The run's name split at its last `/`: this machine's, a real process, no longer running
      const at = run.lastIndexOf('/');
      const pid = Number(run.slice(at + 1));
      return run.slice(0, at) === host && Number.isInteger(pid) && pid > 0 && !isRunning(pid);
    })
    .map(({ id }) => id);
}

// The suites a run can skip: those that need PostgreSQL, without Docker, and those that need its
// TLS, without openssl. A run skips one kind only, as without Docker every PostgreSQL suite goes
const SKIPPED = {
  postgres: { suites: 'PostgreSQL', when: 'Docker does' },
  tls: { suites: 'TLS', when: 'openssl does' }
} as const;

/**
 * Words what a run skipped for want of PostgreSQL, or of its TLS: the list the test script prints
 * after the run, and the note `verify` shows on its Tests line.
 *
 * @param suites - The suites skipped, each `<spec file> > <suite>`, as `describePostgres` logs
 * them.
 * @param reason - Why they were skipped, such as `Docker isn't running` or
 * `openssl isn't installed`.
 * @param kind - What they needed: `postgres`, the server, or `tls`, the server's TLS.
 * @returns `list`, a heading that says what runs them and a line per suite, and `note`, one line.
 */
export function skipReport(
  suites: readonly string[],
  reason: string,
  kind: keyof typeof SKIPPED
): { list: string; note: string } {
  // How many were skipped, in words, then the list under a heading and the one-line note
  const { suites: noun, when } = SKIPPED[kind];
  const counted = `${suites.length} ${noun} ${suites.length === 1 ? 'suite' : 'suites'} skipped`;
  return {
    list: [
      `${counted}: ${reason}. They run when ${when}:`,
      ...suites.map((suite) => `  ${suite}`)
    ].join('\n'),
    note: `${counted}: ${reason}`
  };
}

/**
 * Words the opt-in suites a run skipped (as of 2026-11-28): the list the test script prints after
 * the run, and the note `verify` shows on its Tests line. It is no failure and no warning: the
 * suites run when a person sets their variable.
 *
 * @param lines - What `describeOptIn` logged, one `<spec file> > <suite>: <VARIABLE>=1` per line,
 * a suite once for each pass or file run that skipped it.
 * @returns `list`, a heading and a line per suite, once each, in the order first logged; and
 * `note`, one line.
 */
export function optInReport(lines: readonly string[]): { list: string; note: string } {
  // The suites once each, as the line of a suite skipped again is the same line
  const suites = [...new Set(lines)];
  const counted = `${suites.length} opt-in ${suites.length === 1 ? 'suite' : 'suites'} skipped`;
  return {
    list: [
      `${counted}: they run only when their variable is set, never in CI:`,
      ...suites.map((suite) => `  ${suite}`)
    ].join('\n'),
    note: `${counted}: ${suites.length === 1 ? 'it runs' : 'they run'} only when asked`
  };
}

/**
 * Says where a package's build leaves the binary: `dist/bfloo`, as `packages/cli/scripts/build.ts`
 * builds it, with `.exe` on Windows.
 *
 * @param folder - The package's folder.
 * @param platform - The system it runs on, as `process.platform` names it.
 * @returns The binary's path.
 */
export function binaryPath(folder: string, platform: NodeJS.Platform): string {
  return join(folder, 'dist', platform === 'win32' ? 'bfloo.exe' : 'bfloo');
}
