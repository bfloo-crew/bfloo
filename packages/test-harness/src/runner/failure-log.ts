// Test only: the log of a failed run of the test script (run.ts), for a failure to be read after the
// terminal scrolled away: which tests failed, the commit, the lanes' commands and the whole output
// of the lanes that failed. This file decides its name, its text and the folder's pruning, and
// writes it (docs/testing/README.md, "The log of a failed run")

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { withoutEscapes } from '@bfloo/terminal';

/**
 * The folder at the repository's root where the test script writes the log of each failed run, one
 * file a run. Git ignores it (`.gitignore`).
 */
export const FAILURE_LOG_FOLDER = '.test-failures';

/** How many logs the folder keeps: after a new one is written, the newest this many stay. */
export const KEPT_LOGS = 20;

// What ends a log's name
const LOG_EXTENSION = '.log';

// A log's name: the UTC date and time, the package and the process, as `writeFailureLog` makes
// it. The folder's pruning removes only files named so, never another file someone put there
const LOG_NAME = /^\d{4}-\d{2}-\d{2}T\d{6}Z-.+-\d+\.log$/;

// The line naming the file a block of Bun's output belongs to: `src/a.unit.spec.ts:`
const FILE_HEADER = /^\S+\.[cm]?[jt]sx?:$/;

// A failed test's line: `(fail) outer > inner > the test [1.2ms]`, the title and then the time
const FAILED_TEST_LINE = /^\(fail\) (.*?)(?: \[\d+(?:\.\d+)?m?s\])?$/;

// The line that begins the list of failed tests Bun prints before its counts when a run's output is
// long, in the person's form: `1 tests failed:`, then a `(fail)` line for each, which name tests
// already named under their own files (as of 2026-11-28)
const RECAP_START = /^\d+ tests? failed:$/;

// The seed Bun says when it randomises the order: `--seed=1234`
const SEED_LINE = /--seed[= ](\d+)/;

/** What a failed test's file is said to be when no file line came before it in Bun's output. */
export const UNKNOWN_FILE = 'unknown file';

/** A test that failed, as Bun's output names it. */
export interface FailedTest {
  /** The test's full title: its suites and its own name, joined by ` > `. */
  title: string;
  /** The spec file it is in, as Bun printed it, or {@link UNKNOWN_FILE} when no file line came first. */
  file: string;
}

/** One step of a run, a lane or a step before them, with how it ended. */
export interface LogStep {
  /** What the step is, such as `Quick lane`. */
  name: string;
  /** The command it ran, or none for a step that is a check of the script's own. */
  command?: string[];
  /** Its exit code; 0 means it passed. */
  exitCode: number;
  /** Everything it printed, or the script's own message for a step that has no command. */
  output: string;
}

/** What a log is written from. */
export interface FailureLog {
  /** When the run failed. */
  date: Date;
  /** The test script's process, which tells two runs of one second and one package apart. */
  pid: number;
  /** The package's name, such as `@bfloo/cli`. */
  packageName: string;
  /** The package's folder. */
  folder: string;
  /** The commit and whether the tree had changes, as {@link commitOf} says it. */
  commit: string;
  /** How many worker processes the quick lane had, when it ran. */
  workers?: number;
  /** The flags the person gave `bfloo-test`, which pass on to `bun test`. */
  flags: readonly string[];
  /** The steps the run took, in order, those that passed too. */
  steps: readonly LogStep[];
}

/**
 * Finds the tests Bun reported as failed in a lane's output, each with the spec file Bun printed
 * the block of.
 *
 * @param output - What a lane printed.
 * @returns The failed tests, in the order they were reported, each once, under the file whose
 * header came before its `(fail)` line, whichever side of that line Bun printed its error; the
 * `(fail)` lines of the list Bun ends a long run with are not read. None when the output names
 * none. A line a test prints that looks like Bun's file header or `(fail)` line is read as one; the
 * list is a help, the whole output is below it.
 */
export function failedTestsIn(output: string): FailedTest[] {
  // Each line, read in order: a file's header names the file of the failures after it, and the
  // list of failed tests Bun ends with, which repeats them, is skipped to its last `(fail)` line
  const failed: FailedTest[] = [];
  let file = UNKNOWN_FILE;
  let recap = false;
  for (const line of withoutEscapes(output).split('\n')) {
    const title = FAILED_TEST_LINE.exec(line)?.[1];
    if (RECAP_START.test(line)) {
      recap = true;
    } else if (title !== undefined) {
      if (!recap) {
        failed.push({ title, file });
      }
    } else {
      recap = false;
      if (FILE_HEADER.test(line)) {
        file = line.slice(0, -1);
      }
    }
  }
  return failed;
}

/**
 * Says in which order the tests ran: Bun's own, or a random one and its seed, which runs it again.
 *
 * @param flags - The person's flags.
 * @param output - What the failed lanes printed, where Bun says the seed it picked: each lane picks
 * its own, so only a failed lane's seed runs the failure again.
 * @returns The words for the log.
 */
export function orderOf(flags: readonly string[], output: string): string {
  // 1. No flag asks for a random order
  const seeded = flags.findIndex((flag) => flag === '--seed' || flag.startsWith('--seed='));
  const flag = flags[seeded];
  if (seeded === -1 && !flags.includes('--randomize')) {
    return "the files' own order";
  }

  // 2. The seed the person gave, as `--seed=1` or `--seed 1`, when it is a number, else the one Bun
  // said
  const given = flag?.includes('=')
    ? flag.slice(flag.indexOf('=') + 1)
    : seeded === -1
      ? undefined
      : flags[seeded + 1];
  const seed = given !== undefined && /^\d+$/.test(given) ? given : undefined;
  const said = SEED_LINE.exec(withoutEscapes(output))?.[1];
  const known = seed ?? said;
  return known === undefined ? 'random, the seed not found in the output' : `random, seed ${known}`;
}

/**
 * Names a log: the UTC date and time, the package and the process, so two packages, two runs and
 * two runs at once never share a name, and the names sort by time.
 *
 * @param date - When the run failed.
 * @param packageName - The package's name, `@bfloo/cli` becoming `bfloo-cli`.
 * @param pid - The test script's process.
 * @returns The file's name, such as `2026-11-23T141502Z-bfloo-cli-4242.log`.
 */
export function logName(date: Date, packageName: string, pid: number): string {
  // 1. The date and time in UTC, without the characters a file name dislikes
  const stamp = `${date.toISOString().slice(0, 19).replaceAll(':', '')}Z`;

  // 2. The package's name as a file name's part
  const slug = packageName.replace(/[^A-Za-z0-9._]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return `${stamp}-${slug === '' ? 'package' : slug}-${pid}${LOG_EXTENSION}`;
}

/**
 * Writes what the log says, as text: the facts of the run, the names of the failed tests, then the
 * whole output of each step that failed.
 *
 * @param log - What the log is written from.
 * @returns The log's text.
 */
export function logText(log: FailureLog): string {
  // 1. The steps that failed, and the tests their output names
  const failedSteps = log.steps.filter((step) => step.exitCode !== 0);
  const failed = failedSteps.flatMap((step) => failedTestsIn(step.output));

  // 2. The facts of the run, one line each; a step with a command shows it
  const facts = [
    'bfloo-test: the log of a failed run',
    `Date: ${log.date.toISOString()}`,
    `Package: ${log.packageName}`,
    `Folder: ${log.folder}`,
    `Commit: ${log.commit}`,
    ...(log.workers === undefined ? [] : [`Workers: ${log.workers} in the quick lane`]),
    `Order: ${orderOf(log.flags, failedSteps.map((step) => step.output).join('\n'))}`,
    `Flags: ${log.flags.length === 0 ? 'none' : log.flags.join(' ')}`,
    ...log.steps.map(
      (step) =>
        `${step.name}: ${step.exitCode === 0 ? 'passed' : `failed, exit code ${step.exitCode}`}` +
        (step.command === undefined ? '' : `\n  Command: ${step.command.join(' ')}`)
    )
  ];

  // 3. The failed tests at the top, or why there is no name
  const names =
    failed.length === 0
      ? ['Failed tests: none named. The run failed some other way; what it printed is below.']
      : [
          `Failed tests (${failed.length}):`,
          ...failed.map(({ title, file }) => `  ${title}  (${file})`)
        ];

  // 4. The whole output of each step that failed, untrimmed, without terminal colours
  const outputs = failedSteps.map(
    (step) =>
      `===== ${step.name}: its whole output =====\n${withoutEscapes(step.output).trimEnd()}\n`
  );
  return `${[facts.join('\n'), names.join('\n'), ...outputs].join('\n\n')}\n`;
}

/**
 * Removes the oldest logs of a folder, leaving the newest {@link KEPT_LOGS}. Only files named as
 * a log is are looked at.
 *
 * @param folder - The logs' folder.
 * @param keep - The log just written, which is never removed.
 */
export function pruneLogs(folder: string, keep: string): void {
  // The names, newest first (the UTC time leads each), and what is past the kept count
  const names = readdirSync(folder)
    .filter((name) => LOG_NAME.test(name))
    .sort()
    .reverse();
  for (const name of names.slice(KEPT_LOGS)) {
    if (name !== keep) {
      rmSync(join(folder, name), { force: true });
    }
  }
}

/**
 * Writes the log of a failed run, in its folder, and prunes the folder.
 *
 * @param root - The repository's root, or the package's folder where it is no repository.
 * @param log - What the log is written from.
 * @returns The log's path, or why it could not be written: a log is a help, so the failure of the
 * run it describes stays the run's failure.
 */
export function writeFailureLog(
  root: string,
  log: FailureLog
): { path: string } | { problem: string } {
  // 1. The folder, made when it isn't there, and the log in it; an existing file of the same name
  // is never overwritten
  const folder = join(root, FAILURE_LOG_FOLDER);
  const name = logName(log.date, log.packageName, log.pid);
  const path = join(folder, name);
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path, logText(log), { flag: 'wx' });

    // 2. The folder pruned, after the write, so the new log counts among the newest
    pruneLogs(folder, name);
    return { path };
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Says which commit a folder is at and whether it has changes not committed.
 *
 * @param folder - A folder in a repository.
 * @returns `abc1234, clean` or `abc1234, with uncommitted changes`; `unknown, not a git repository`
 * where git can't say.
 */
export function commitOf(folder: string): string {
  // 1. The short hash of HEAD; git failing says there is no repository, or no commit yet
  const head = gitSays(folder, ['rev-parse', '--short', 'HEAD']);
  if (head === undefined) {
    return 'unknown, not a git repository';
  }

  // 2. Whether the tree has changes, tracked or not
  const dirty = (gitSays(folder, ['status', '--porcelain']) ?? '') !== '';
  return `${head}, ${dirty ? 'with uncommitted changes' : 'clean'}`;
}

/**
 * Finds the repository's root for a folder, where the logs' folder goes.
 *
 * @param folder - A folder in a repository.
 * @returns The root; the folder itself where git can't say.
 */
export function rootOf(folder: string): string {
  return gitSays(folder, ['rev-parse', '--show-toplevel']) ?? folder;
}

// What git prints on standard output for arguments, trimmed; none when git fails or isn't there (a
// run with a PATH of Bun alone), as the log is a help and never changes how the run ends
function gitSays(folder: string, args: string[]): string | undefined {
  try {
    const run = Bun.spawnSync(['git', ...args], { cwd: folder });
    return run.success ? run.stdout.toString().trim() : undefined;
  } catch {
    return undefined;
  }
}
