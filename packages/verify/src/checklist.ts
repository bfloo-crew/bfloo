// The checks `bun run verify` runs, in order, and how each one runs: a root package.json script, or
// a check of verify's own. The run itself, the checklist it prints and its exit code are main.ts's

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Colours, coloursOf } from '@bfloo/terminal';

import { collectFailures } from './collect-failures.ts';
import { count } from './count.ts';
import { failureReport } from './failure-report.ts';
import { lockedPackages, lockfileProblems, readManifests, strayLockfiles } from './lockfile.ts';
import type { CheckName } from './options.ts';
import { withoutControlCodes } from './plain-text.ts';
import { type CountProblem, countProblem, type SpecCount } from './spec-count.ts';
import {
  TEST_COUNT_ONLY_VARIABLE,
  TEST_PROGRESS_VARIABLE,
  withNotes,
  withTestNotes
} from './test-notes.ts';
import {
  announcedByPackage,
  createTestProgress,
  type FailureFile,
  type TestResult,
  testsDetail
} from './test-progress.ts';
import { workspaceTests } from './workspace-scripts.ts';

/** The repository's root, where every script runs and the files checked sit. */
export const ROOT = join(import.meta.dirname, '..', '..', '..');

/** What one check ended with. */
export interface Outcome {
  /** Whether it passed. */
  passed: boolean;
  /** A few words for the checklist line, such as `145 packages, all from npm`. */
  detail?: string;
  /** What failed, shown under the checklist. */
  output?: string;
  /** Whether the output already went to the terminal as the tool wrote it. */
  streamed?: boolean;
  /** Whether the output is already laid out for the report, so it is shown whole, never trimmed. */
  shaped?: boolean;
  /**
   * The shaped output cut to its limit between failures, for where nothing is kept but a person's
   * screen and the step summary (not CI's log, which shows the whole `output`); left out where the
   * output is no report of failures, which is then cut by its lines.
   */
  cut?: string;
  /**
   * What verify itself adds under the output of a tool that failed, shown whole after the output
   * is trimmed, such as the line saying the count of spec files failed too.
   */
  after?: string;
  /** The exit code of the tool the check ran, for a check that runs one. */
  exitCode?: number;
  /**
   * The paths of the logs the failed test runs wrote with their whole output; the report ends with
   * a line for each, which is never trimmed, and a CI run prints their content.
   */
  failureLogs?: string[];
}

/** What the Tests check reads of a failed run besides the output of the test script. */
export interface TestFailureSources {
  /** The names of the packages with a test script, from their package.json. */
  packages: readonly string[];
  /** The JSON files of the failures the progress file names, by package. */
  files: readonly FailureFile[];
  /** The packages that wrote the log of a failed run. */
  logged: readonly string[];
  /** The repository's root, which the packages' folders are in. */
  root: string;
  /** How many colours the report is shown in. */
  colours: Colours;
}

/** One check: its name, its label on the checklist, and how it runs. */
export interface Check {
  /** The name a person types to ask for it, such as `lockfile`. */
  name: CheckName;
  /** The label, such as `Lockfile`. */
  label: string;
  /**
   * Runs the check.
   *
   * @param verbose - Whether a tool's own output streams to the terminal as it runs.
   * @param live - Told how far the check has come, as a few words for its line, while it runs; left
   * out where nothing shows them. Only the tests have any.
   * @param share - Told for each tenth of its work the run has done, in order and each once, with
   * the percent (10, 20, … 90), for a log that cannot redraw a line; left out where nothing shows it. Only
   * the tests have any.
   * @returns What it ended with.
   */
  run: (
    verbose: boolean,
    live?: (detail: string) => void,
    share?: (percent: number) => void
  ) => Promise<Outcome>;
}

// What a tool printed, kept to its final state: a progress line rewritten with `\r` keeps its last
// version, and every control code is dropped (colours too), so the failure report reads like a
// plain log and a name in it can't act on the terminal. Windows line endings go first, or their
// `\r` would empty every line
const sanitize = (text: string) =>
  withoutControlCodes(
    text
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.split('\r').at(-1) ?? '')
      .join('\n')
  ).trim();

// The tool running now, if any, for a signal to reach (`stopRunning`)
let running: ReturnType<typeof Bun.spawn> | undefined;

// Whether verify was sent a signal (`stopRunning`), so a check that has more than one run to make
// does not start the next
let halted = false;

/**
 * Sends a signal to the tool a check is running, if one is, so it stops even when the signal
 * reached verify alone.
 *
 * @param signal - The signal verify was sent.
 */
export function stopRunning(signal: 'SIGINT' | 'SIGTERM'): void {
  halted = true;
  running?.kill(signal);
}

// Reads a pipe of the tool as it writes; `onPiece` is told each piece as it comes. A stream that
// isn't a pipe (a tool that streams to the terminal) has nothing to read
async function readPipe(stream: unknown, onPiece: (text: string) => void): Promise<void> {
  // 1. Nothing to read from a stream that isn't a pipe
  if (!(stream instanceof ReadableStream)) {
    return;
  }

  // 2. Each chunk decoded, a character cut between two chunks held for the next
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    onPiece(decoder.decode(value, { stream: true }));
  }

  // 3. Whatever the decoder still held
  onPiece(decoder.decode());
}

// Keeps what a tool writes on its two streams as one text in the order the lines came, so a line
// the tool wrote last stays last: each stream's last line, cut across two pieces, is joined before
// it takes its place, and a line still open when both streams end (no newline) comes after the
// others, standard output's first
function lineJoiner(): {
  add: (source: 'stdout' | 'stderr', text: string) => void;
  text: () => string;
} {
  // 1. The lines whole so far, and each stream's cut line
  const lines: string[] = [];
  const open = { stdout: '', stderr: '' };
  return {
    // 2. A piece: the open line finished by its start, every other line whole, the last held open
    add: (source, text) => {
      const parts = `${open[source]}${text}`.split('\n');
      open[source] = parts.pop() ?? '';
      lines.push(...parts);
    },
    // 3. The text so far, the lines still open at its end
    text: () => [...lines, ...[open.stdout, open.stderr].filter((line) => line !== '')].join('\n')
  };
}

// Runs a root package.json script, so verify runs exactly what `bun run <script>` does, with
// `env` added to verify's own environment; `onOutput` is told what the script writes as it comes
async function script(
  name: string,
  beVerbose: boolean,
  env: Record<string, string> = {},
  onOutput?: (source: 'stdout' | 'stderr', text: string) => void
): Promise<Outcome> {
  return runTool([process.execPath, 'run', name], ROOT, beVerbose, env, onOutput);
}

/**
 * Runs a tool and says how it ended, its output made safe for the report.
 *
 * @param command - The command and its arguments.
 * @param cwd - The folder it runs in.
 * @param beVerbose - Whether its output streams to the terminal as it runs, and is not kept.
 * @param env - What is added to verify's own environment.
 * @param onOutput - Told what it writes as it comes.
 * @returns Passed when it exited 0, with what it printed cleaned up: both streams in one text, a
 * line after the line the tool wrote before it, whichever stream each came on.
 */
export async function runTool(
  command: string[],
  cwd: string,
  beVerbose: boolean,
  env: Record<string, string> = {},
  onOutput?: (source: 'stdout' | 'stderr', text: string) => void
): Promise<Outcome> {
  // 1. The tool, its output streamed when verbose and kept otherwise; kept as the running tool for
  // a signal to reach
  const child = Bun.spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: beVerbose ? 'inherit' : 'pipe',
    stderr: beVerbose ? 'inherit' : 'pipe'
  });
  running = child;

  // 2. Both pipes are read as the tool writes: one left unread fills up and stalls the tool. The
  // lines of both are kept in the order they came
  const joined = lineJoiner();
  await Promise.all([
    readPipe(child.stdout, (text) => {
      joined.add('stdout', text);
      onOutput?.('stdout', text);
    }),
    readPipe(child.stderr, (text) => {
      joined.add('stderr', text);
      onOutput?.('stderr', text);
    })
  ]);
  const code = await child.exited;
  running = undefined;

  // 3. Passed when it exited 0, with what it printed cleaned up for the report
  return {
    passed: code === 0,
    output: sanitize(joined.text()),
    streamed: beVerbose,
    exitCode: code
  };
}

// The Bun running verify against the version package.json pins
async function bunVersion(): Promise<Outcome> {
  // 1. The version package.json pins, alone: Corepack's form adds `+sha512.<hash>` after it
  const manifest: unknown = await Bun.file(join(ROOT, 'package.json')).json();
  const field =
    typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest
      ? manifest.packageManager
      : undefined;
  const pinned = typeof field === 'string' ? /^bun@([^+]+)/.exec(field)?.[1] : undefined;

  // 2. None pinned is a failure of its own
  if (pinned === undefined) {
    return { passed: false, output: 'package.json names no `"packageManager": "bun@<version>"`.' };
  }

  // 3. Another Bun fails, saying which and where to get the right one
  if (Bun.version !== pinned) {
    return {
      passed: false,
      detail: `${Bun.version}, not ${pinned}`,
      output: `This is Bun ${Bun.version}, and package.json pins ${pinned}: CI builds with exactly that.\nInstall it (CONTRIBUTING.md, What you need) and run verify again.`
    };
  }
  return { passed: true, detail: pinned };
}

// bun.lock against every package.json, and no other package manager's lockfile anywhere
async function lockfile(): Promise<Outcome> {
  // 1. The repository's files, committed or not, but never what .gitignore leaves out: a lockfile
  // counts before its first commit, and one in node_modules never does
  const command = ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const listed = Bun.spawnSync(command, { cwd: ROOT });
  if (!listed.success) {
    return {
      passed: false,
      detail: 'git failed',
      output: `git ls-files failed, so stray lockfiles can't be looked for: ${listed.stderr.toString().trim()}`
    };
  }

  // 2. Another package manager's lockfile, anywhere
  const files = listed.stdout.toString().split('\0').filter(Boolean);
  const problems = strayLockfiles(files).map(
    (path) => `${path}: another package manager's lockfile`
  );

  // 3. bun.lock against the registry rule and every package.json
  const lock: unknown = Bun.JSONC.parse(await Bun.file(join(ROOT, 'bun.lock')).text());
  problems.push(...lockfileProblems(lock, await readManifests(ROOT)));

  // 4. Passed with the count of packages, or failed with each problem
  return problems.length === 0
    ? { passed: true, detail: `${lockedPackages(lock).length} packages, all from npm` }
    : { passed: false, detail: count(problems.length, 'problem'), output: problems.join('\n') };
}

// Prettier names each file it would change on a `[warn] <file>` line, and a file it can't read on
// an `[error] <file>: …` line, which `bun run format` can't fix either
async function formatting(beVerbose: boolean): Promise<Outcome> {
  // 1. Prettier's check; passed, or streamed already, it stands as it is
  const outcome = await script('format:check', beVerbose);
  if (outcome.passed || beVerbose) {
    return outcome;
  }

  // 2. The files it would change and those it can't read, from its lines; with no file named, its
  // own output stands
  const lines = (outcome.output ?? '').split('\n');
  const files = lines
    .filter((line) => line.startsWith('[warn] ') && !line.includes('Code style issues'))
    .map((line) => line.slice('[warn] '.length));
  const errors = lines.filter((line) => line.startsWith('[error] '));
  if (files.length === 0) {
    return outcome;
  }

  // 3. The files, the errors, and the command that fixes them: a list shown whole
  return {
    passed: false,
    detail: count(files.length, 'file'),
    output: [files.join('\n'), errors.join('\n'), 'Fix with: bun run format']
      .filter(Boolean)
      .join('\n\n'),
    shaped: true
  };
}

// What the Tests check's report ends with when a package's test script breaks the rule
const TEST_SCRIPT_RULE =
  "A package's test script is bfloo-test, so the test harness runs it (docs/testing/README.md).";

// How often the progress file is read while the tests run, in milliseconds
const PROGRESS_POLL_MS = 250;

// How many of the count's last lines are kept to say why it failed
const COUNT_LINES = 10;

// Each package's spec files, for the progress and the shares: the test script run once with
// BFLOO_TEST_COUNT_ONLY, which announces each package's files and runs nothing. A count that could
// not be made says why: its run exited non-zero, a package with a test script announced nothing in
// it, or it could not be run at all; the Tests check fails for it (`countProblem`)
async function countSpecFiles(names: readonly string[]): Promise<SpecCount> {
  try {
    const { result } = await withTestNotes(async (env): Promise<SpecCount> => {
      // 1. The count only run, and what each package announced in it
      const counted = await script('test', false, { ...env, [TEST_COUNT_ONLY_VARIABLE]: '1' });
      const file = env[TEST_PROGRESS_VARIABLE];
      const files =
        file !== undefined && existsSync(file)
          ? announcedByPackage(readFileSync(file, 'utf8'))
          : new Map<string, number>();

      // 2. Its last lines, which say why when it failed
      const lines = (counted.output ?? '')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .slice(-COUNT_LINES);

      // 3. A run that exited non-zero, or a package with a test script that announced nothing
      if (!counted.passed) {
        return {
          files,
          failure: { reason: `its run exited with code ${counted.exitCode}`, lines }
        };
      }
      const silent = names.filter((name) => !files.has(name));
      return silent.length === 0
        ? { files }
        : { files, failure: { reason: `${silent.join(', ')} announced no spec files`, lines } };
    });
    return result;
  } catch (error) {
    // A count that could not be run at all fails the check, with what stopped it
    return {
      files: new Map<string, number>(),
      failure: { reason: 'it could not be run', lines: [String(error)] }
    };
  }
}

// The tests, with how far they have come told to `live` as they run, and each tenth of the run's
// spec files done to `share`. What the test script noted about the run, such as the PostgreSQL
// suites it skipped without Docker, goes on the Tests line after the count, passed or not: a skip
// must not pass unseen
async function tests(
  beVerbose: boolean,
  live?: (detail: string) => void,
  share?: (percent: number) => void
): Promise<Outcome> {
  // 1. The rule about the packages' test scripts, before anything runs: a package off the harness
  // would run no setup, write no progress and, with no name, have its lines read as nobody's
  const { names, problems } = workspaceTests(await readManifests(ROOT));
  // A signal that came while the manifests were read stops the check before the count starts
  if (halted) {
    return { passed: false, detail: 'stopped', output: '' };
  }
  if (problems.length > 0) {
    return {
      passed: false,
      detail: count(problems.length, 'test script problem'),
      output: [...problems, TEST_SCRIPT_RULE].join('\n'),
      shaped: true
    };
  }

  // 2. Each package's spec files, counted first on every run, so the progress rests on a number
  // the real run is then held to; and a reader of what the run writes. It knows only what this run
  // does: never a count remembered from an earlier one. A count that could not be made gives no
  // shares
  const specs = await countSpecFiles(names);
  // A signal that came during the count stops the check before the real run starts
  if (halted) {
    return { passed: false, detail: 'stopped', output: '' };
  }
  const progress = createTestProgress(specs.failure === undefined ? specs.files : undefined, names);

  // 3. The run, its progress file read every few hundred milliseconds while it runs
  const { result, notes } = await withTestNotes(async (env) => {
    const file = env[TEST_PROGRESS_VARIABLE];
    const poll = () => {
      if (file !== undefined && existsSync(file)) {
        progress.ticks(readFileSync(file, 'utf8'));
        const detail = progress.live();
        if (detail !== undefined) {
          live?.(detail);
        }
        // The run's new tenths, each told in order, for a log that can't redraw a line
        for (const percent of progress.milestone()) {
          share?.(percent);
        }
      }
    };
    // Polling only where something shows what it reads
    const watched = live !== undefined || share !== undefined;
    const timer = !watched || beVerbose ? undefined : setInterval(poll, PROGRESS_POLL_MS);
    try {
      // The progress file read once more as the run ends, for the log of a failed run it holds
      // the path of, however the run was shown; the file is removed once the run has ended
      const outcome = await script('test', beVerbose, env, progress.output);
      if (file !== undefined && existsSync(file)) {
        progress.ticks(readFileSync(file, 'utf8'));
      }
      return outcome;
    } finally {
      clearInterval(timer);
    }
  });

  // 4. How it ended, the count held to what each package announced as its real run started (the
  // progress file was read once more as the run ended, in `-v` too)
  return finishTests(
    result,
    progress.result(),
    notes,
    beVerbose,
    progress.failureLogs(),
    countProblem(specs, progress.announcements(), result.passed),
    {
      packages: names,
      files: progress.failureFiles(),
      logged: progress.loggedPackages(),
      root: ROOT,
      colours: coloursOf({ isTTY: process.stdout.isTTY === true, env: process.env })
    }
  );
}

// The output of a failed test run as a report of its failures, shaped, whole and cut; nothing when
// there is nothing to show, so the script's own output stays
function reportOf(output: string, sources: TestFailureSources): Partial<Outcome> {
  const { failures, missing } = collectFailures({ output, ...sources });
  const report = failureReport(
    { failures, missing, output, packages: sources.packages },
    { root: sources.root, colours: sources.colours }
  );
  return report.whole === '' ? {} : { output: report.whole, cut: report.cut, shaped: true };
}

/**
 * The Tests check's outcome: the run's own, with the Tests line's count and the script's notes.
 *
 * @param result - How the test script ended.
 * @param summary - What the packages' summaries came to.
 * @param notes - The lines the script noted.
 * @param beVerbose - Whether the output streamed, so there is no count to show.
 * @param logs - The paths of the logs the failed runs wrote, as the progress file named them.
 * @param problem - What is wrong with the count of spec files, if anything: a run that passed then
 * fails with the problem as its output and its words on the Tests line, and a run that failed
 * keeps its detail and failure, with the problem added under them.
 * @param sources - What a failed run's report is made from, besides the script's output: the JSON
 * of each package's failures, as the progress file names them, and where they and the sources they
 * name sit. Left out, the run's output stays as it is, as a run that streamed has.
 * @returns The outcome, with the logs' paths when it failed, and for a failed run that did not
 * stream its report of the failures, shaped (whole in `output`, cut in `cut`): each failed test
 * from the harness's results, and for a package with none, why and the script's lines of it.
 */
export function finishTests(
  result: Outcome,
  summary: TestResult,
  notes: readonly string[],
  beVerbose: boolean,
  logs: readonly string[] = [],
  problem?: CountProblem,
  sources?: TestFailureSources
): Outcome {
  // 1. The logs of a failed run, which the report points at; a passed run has none to show
  const failureLogs = result.passed || logs.length === 0 ? {} : { failureLogs: [...logs] };

  // 2. The run's own outcome. Verbose output went to the terminal, so there is no count; otherwise
  // the Tests line's count: a run that failed with no test counted as failed (a build, a file that
  // didn't load) says so, or its count alone would read as a pass
  const counted: Outcome = beVerbose
    ? { ...result, ...failureLogs }
    : { ...result, ...failureLogs, detail: testsDetail(result.passed, summary) };

  // 2b. A failed run's output replaced by the report of its failures, which says why even where
  // the harness left no results; kept as the script printed it where there is nothing to say
  const ended =
    result.passed || result.streamed || sources === undefined
      ? counted
      : { ...counted, ...reportOf(result.output ?? '', sources) };

  // 3. A count that is wrong: the words join the count of a run that passed, which is now a
  // failure shown whole (even when verbose, where it was not streamed); a run that failed keeps
  // its detail and its output, the problem added under them
  if (problem === undefined) {
    return withNotes(ended, notes);
  }
  return withNotes(
    result.passed
      ? {
          ...ended,
          passed: false,
          detail: [ended.detail, problem.words].filter(Boolean).join(', '),
          output: problem.report,
          shaped: true,
          streamed: false
        }
      : { ...ended, after: problem.addendum },
    notes
  );
}

/** The checks, in the order they run and are listed. */
export const CHECKS: Check[] = [
  { name: 'bun', label: 'Bun version', run: bunVersion },
  { name: 'lockfile', label: 'Lockfile', run: lockfile },
  { name: 'formatting', label: 'Formatting', run: formatting },
  { name: 'types', label: 'Types', run: (beVerbose) => script('check', beVerbose) },
  { name: 'lint', label: 'Lint', run: (beVerbose) => script('lint', beVerbose) },
  { name: 'tests', label: 'Tests', run: tests }
];
