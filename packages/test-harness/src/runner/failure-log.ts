// Test only: the log of a failed run of the test script (run.ts), for a failure to be read after the
// terminal scrolled away: what each lane's result says (runner/lane-result.ts: the tests Bun's
// JUnit report names as failed, each under its own file with its place; the files that failed to
// load, with the console's block for each; why a report is missing or refused; the files that
// registered no test or never ran), the commit, the lanes' commands and the whole output of the
// steps that failed. This file decides its name, its text and the folder's pruning, and writes it
// (docs/testing/README.md, "The log of a failed run"). The folder also holds, beside each log, the
// JSON of the run's failures (runner/failure-json.ts), named from the log's name; the pruning
// here counts a log and its JSON as one run. Which test failed is never read from the console
// here; only the seed is

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { printableLine, withoutEscapes } from '@bfloo/terminal';

import { withoutGitVariables } from './environment.ts';
import {
  type LaneBlock,
  type LaneResult,
  namesFailure,
  placeText,
  titleOf
} from './lane-result.ts';

/**
 * The folder at the repository's root where the test script writes the log of each failed run, one
 * file a run. Git ignores it (`.gitignore`).
 */
export const FAILURE_LOG_FOLDER = '.test-failures';

/**
 * How many runs the folder keeps, each a log and its JSON: after a new one is written, the newest
 * this many stay.
 */
export const KEPT_LOGS = 20;

// What ends a log's name
const LOG_EXTENSION = '.log';

// What ends the name of the JSON of a run's failures (runner/failure-json.ts), beside its log
const JSON_EXTENSION = '.json';

// A file of a run: the UTC date and time, the package and the process, which is the run's stem,
// then the log's extension or the JSON's, as `writeFailureLog` and `writeFailuresJson` make it. The
// folder's pruning removes only files named so, never another file someone put there
const RUN_FILE = /^(\d{4}-\d{2}-\d{2}T\d{6}Z-.+-\d+)\.(?:log|json)$/;

// The seed Bun says when it randomises the order: `--seed=1234`
const SEED_LINE = /--seed[= ](\d+)/;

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
  /** What a lane made of its run; none for a step that is no lane (the build, Docker). */
  result?: LaneResult;
  /**
   * The line the script printed as the lane started (`laneLineOf`); a lane's only. Left out, the
   * JSON of the failures says none.
   */
  line?: string;
  /**
   * The harness's own sentence for a step that is no lane and failed (the build that broke, Docker
   * missing in CI, the script that broke itself); a lane's sentence is in its result. Left out,
   * the JSON of the failures says none.
   */
  sentence?: string;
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
 * Names the JSON of a run's failures from the run's log: the same name with the extension `.json`,
 * so the two are found, and pruned, as a pair.
 *
 * @param name - A log's name, as {@link logName} makes it.
 * @returns The JSON's name, such as `2026-11-23T141502Z-bfloo-cli-4242.json`.
 */
export function failuresName(name: string): string {
  // The extension swapped; a name that is no log's gets the JSON's added, so the result is never
  // the log's own name
  return `${name.endsWith(LOG_EXTENSION) ? name.slice(0, -LOG_EXTENSION.length) : name}${JSON_EXTENSION}`;
}

// Indents every line of a text by a number of spaces
function indented(text: string, spaces: number): string[] {
  return text.split('\n').map((line) => `${' '.repeat(spaces)}${line}`);
}

// Says console blocks, each under the file it is for, as the log shows them
function blockLines(blocks: readonly LaneBlock[]): string[] {
  return blocks.flatMap(({ file, text }) => [`    ${printableLine(file)}`, ...indented(text, 6)]);
}

// What a lane's result says, as the log's lines, none for a result that names nothing and has
// nothing to say (a lane that failed some other way is told by its whole output below)
function resultLines(name: string, result: LaneResult): string[] {
  // 1. The failed tests, each once, under its own file, with its place
  const lines: string[] = [];
  if (result.failed.length > 0) {
    const files = [...new Set(result.failed.map((test) => test.file))];
    lines.push(`  Failed tests (${result.failed.length}):`);
    for (const file of files) {
      lines.push(`    ${printableLine(file)}`);
      for (const test of result.failed.filter((failed) => failed.file === file)) {
        lines.push(`      ${titleOf(test)}  (${placeText(test)})`);
      }
    }
  }

  // 2. The files that failed to load and the errors outside tests under files that ran, each with
  // the console's block, whole
  if (result.loadFailures.length > 0) {
    lines.push(`  Files that failed to load (${result.loadFailures.length}):`);
    lines.push(...blockLines(result.loadFailures));
  }
  if (result.unhandled.length > 0) {
    lines.push(`  Errors outside tests, under files that ran (${result.unhandled.length}):`);
    lines.push(...blockLines(result.unhandled));
  }
  if (result.noTests.length > 0) {
    lines.push(
      `  Files with no test in the report and no error of their own (no test registered, or never run): ${result.noTests.map(printableLine).join(', ')}`
    );
  }

  // 3. Why the report is not read, the script's own sentence, what else the result notes, and,
  // where nothing names the failure, that the whole output below is all there is to go by
  if (result.reportProblem !== undefined) {
    lines.push(`  ${result.reportProblem}.`);
  }
  if (result.sentence !== undefined) {
    lines.push(`  ${result.sentence}.`);
  }
  lines.push(...result.notes.map((note) => `  ${note}`));
  if (result.console !== undefined) {
    lines.push('  What it printed, but for its passing tests, is in its whole output below.');
  }
  return lines.length === 0 ? [] : [`${name}:`, ...lines];
}

/**
 * Writes what the log says, as text: the facts of the run, what each lane that failed says (the
 * failed tests by file with their place, the files that failed to load, why a report is missing),
 * then the whole output of each step that failed.
 *
 * @param log - What the log is written from.
 * @returns The log's text.
 */
export function logText(log: FailureLog): string {
  // 1. The steps that failed, and what their lanes' results say
  const failedSteps = log.steps.filter((step) => step.exitCode !== 0);
  const said = failedSteps
    .flatMap((step) => (step.result === undefined ? [] : [resultLines(step.name, step.result)]))
    .filter((lines) => lines.length > 0);
  const named = failedSteps.some(({ result }) => result !== undefined && namesFailure(result));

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

  // 3. What the lanes say at the top, each lane apart, or that no failure is named
  const names = [
    ...(named
      ? []
      : [
          // A lane's own lines below say what is known; with none, only the output tells
          said.length > 0
            ? 'Failed tests: none named.'
            : 'Failed tests: none named. The run failed some other way; what it printed is below.'
        ]),
    ...said.flatMap((lines, index) => (index === 0 ? lines : ['', ...lines]))
  ];

  // 4. The whole output of each step that failed, untrimmed, without terminal colours
  const outputs = failedSteps.map(
    (step) =>
      `===== ${step.name}: its whole output =====\n${withoutEscapes(step.output).trimEnd()}\n`
  );
  return `${[facts.join('\n'), names.join('\n'), ...outputs].join('\n\n')}\n`;
}

/**
 * Removes the oldest runs' files from a folder, leaving the newest {@link KEPT_LOGS} runs. A run is
 * its stem (a log's name, or its JSON's, without the extension), so a log and its JSON are one run:
 * kept together, removed together. A JSON whose log is gone (it failed to write, or someone removed
 * it) is a run of its own by the same rule, as is a log with no JSON, and is kept or removed by its
 * age like any. Only files named as a run's are looked at.
 *
 * @param folder - The logs' folder.
 * @param keep - The name of a file just written, whose run is never removed.
 */
export function pruneLogs(folder: string, keep: string): void {
  // 1. Each file of a run grouped under its stem; the stems newest first (the UTC time leads each)
  const files = new Map<string, string[]>();
  for (const name of readdirSync(folder)) {
    const stem = RUN_FILE.exec(name)?.[1];
    if (stem !== undefined) {
      files.set(stem, [...(files.get(stem) ?? []), name]);
    }
  }
  const stems = [...files.keys()].sort().reverse();

  // 2. The files of the runs past the kept count removed, but the run of the file just written
  const keptStem = RUN_FILE.exec(keep)?.[1];
  for (const stem of stems.slice(KEPT_LOGS)) {
    if (stem !== keptStem) {
      for (const name of files.get(stem) ?? []) {
        rmSync(join(folder, name), { force: true });
      }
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
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }

  // 2. The folder pruned, after the write, so the new log counts among the newest runs; pruning is
  // housekeeping, so its failure never turns a written log into a problem
  try {
    pruneLogs(folder, name);
  } catch {
    // The next run's prune takes the runs this one left
  }
  return { path };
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
// run with a PATH of Bun alone), as the log is a help and never changes how the run ends. Git gets
// the script's environment without its `GIT_` variables: inside a git hook they would point it at
// the hook's repository, not the folder's
function gitSays(folder: string, args: string[]): string | undefined {
  try {
    const run = Bun.spawnSync(['git', ...args], {
      cwd: folder,
      env: withoutGitVariables(process.env)
    });
    return run.success ? run.stdout.toString().trim() : undefined;
  } catch {
    return undefined;
  }
}
