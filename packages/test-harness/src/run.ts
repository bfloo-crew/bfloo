#!/usr/bin/env -S bun --no-env-file
// Test only: the test script, `bfloo-test`, that every package's `test` script runs
// (docs/testing/README.md, "Commands"). It runs in the package's folder:
// 1. in a run that will run a binary spec (one of the files of its passes, so not a run of another
//    lane or of a major that takes no such file), it builds the binary once, with the package's own
//    `build`, then runs it once with `--version`, its output not shown, so the first launch of a
//    freshly built binary (the slow one) isn't a test's. That run has a generous limit of its own,
//    not a test's, and a binary that doesn't start ends the run;
// 2. before anything is built or started (step 0 of the code), it works out which PostgreSQL majors
//    the run takes and the passes over them. A whole run (no path filter and no `-t`) takes all
//    four majors the Dockerfile pins; a run given a path or `-t` takes the primary
//    (`PRIMARY_MAJOR`) only, and says so in a line when a selected spec file holds a suite for
//    every major (`versions: 'every'`); BFLOO_TEST_POSTGRES_VERSIONS overrides both (`all`, or one
//    major; empty counts as unset); BFLOO_TEST_LANE takes one lane alone (`quick` or `container`;
//    unset or empty takes both), so CI can run the lanes as parts in jobs of their own: the
//    other lane's files are left out of every pass, in the plan itself, before the files are
//    announced. The primary major's pass runs every selected spec file of the lane, as a
//    run on one server always did; each other major's pass runs only the quick-lane files that
//    hold a suite declared `versions: 'every'`, found by a loose scan of the file's text
//    (runner/versions.ts), and in them only the tests of the suites whose title ends with its
//    version (a test name pattern the pass adds, joined to the person's own when there is one). A
//    pass with no file is skipped, with no pull, no container and no docker call;
// 3. in a package whose specs import describePostgres, each pass starts one PostgreSQL container
//    of its major, one at a time (the previous pass's container removed first), checked to be
//    that major once it answers, after removing the ones crashed runs left behind (once, with
//    the Docker and openssl checks and the certificates), with TLS from certificates this
//    machine's openssl makes for the run. Without Docker, only the first pass runs, its suites
//    skipped locally, and listed after the run, once; without openssl, so are the suites that ask
//    for TLS; in CI, the run fails instead;
// 4. each pass runs `bun test` in lanes, each spec file in a fresh process state, a time limit of
//    20 seconds a test, no `.env` file read, no libpq `PG*` variable, no `GITHUB_ACTIONS` (with it
//    Bun prints a form of its own), no `GIT_` variable (a git hook's would point the specs'
//    repositories at its own), and the harness's setup. It lists the files itself and passes
//    them as explicit paths. The quick lane comes first: every
//    file that starts no container of its own, run together by worker processes (one per core, or
//    BFLOO_TEST_WORKERS), with a stand-in `docker` first on the PATH that fails any spec running
//    docker, saying to name it `*.docker.spec.ts`. The container lane follows (the primary
//    major's pass only), also when the quick lane failed: the `*.docker.spec.ts` files, one at
//    a time, so Docker never boots more than one file's containers at once. A lane with no file
//    is not run, and another major's pass names its lane for it (`Quick lane, PostgreSQL 17`). A
//    failing lane does not stop the next pass. The person's arguments pass on: a path filter
//    selects files within each lane (a substring of the path; a `./` or `/` start names one
//    file, or the files under a folder), a flag goes to every lane, except `--parallel`, which
//    the script refuses, as it sets the workers itself, and `--reporter` and `--reporter-outfile`,
//    refused too, as it asks Bun for each lane's JUnit report itself: a file in a folder of the
//    run's own in the system's temp folder, one for each pass and lane, deleted before the lane
//    runs and removed with the run's other logs (made when the first lane is about to run: a count
//    only run makes none); runner/junit.ts reads one. A test name pattern (`-t`) also passes
//    `--pass-with-no-tests`, as it often matches in one lane only. A pass's container is removed
//    after it, also when a lane fails or the run is stopped, whenever the signal comes. A
//    container that stopped before PostgreSQL answered has its last lines shown first;
// 5. it lists the suites it skipped, and notes them for verify's Tests line, then the suites that
//    wait to run on every major (describePostgres's `waits`), each once, then the opt-in suites
//    skipped for want of their own variable (`describeOptIn`, logged in a file of the run's own,
//    BFLOO_TEST_OPT_IN_LOG; noted too, and no failure: CI never sets them, as of 2026-11-28).
//    When verify runs the tests (BFLOO_TEST_PROGRESS), it also writes how many files the lanes
//    of all passes will run, once, as the first pass starts, and a `lane` line with the lane's
//    file count after each
//    lane's `bun test` ends (also when it failed or a signal stopped it), and the setup a line as
//    each test and each file ends; every line goes through progress-notes.ts. With
//    BFLOO_TEST_COUNT_ONLY=1 the script ends right after that announcement, with exit code 0, as
//    it builds, pulls, starts and runs nothing (verify's count of the run's files, in CI). A run
//    with no pass (a part with nothing to run: another major than the primary and no suite for
//    every major, or a lane with no file) says why, announces 0 files and ends with exit code 0,
//    so verify's count finds the package, which announced;
// 6. when the run failed (a lane, the build, the binary's start, Docker in CI, PostgreSQL's start),
//    it writes the log of the run (runner/failure-log.ts: a file in the repository's
//    `.test-failures/`, the newest 20 kept) and says its path as its last line, and in verify's
//    progress file. Each lane's output is shown as it comes and kept for the log, so a lane's
//    stdout and stderr are pipes this script reads (as of 2026-11-23). Which tests failed is not
//    read from that output: when a lane ends, its JUnit report is read and made, with the lane's
//    exit code, files and output, into the lane's result (runner/lane-result.ts: the failed tests
//    under their own files, the files that failed to load told by the console's block for each,
//    why a report is missing or refused), which the log says (runner/failure-log.ts). Beside the
//    log it writes the JSON of the run's failures, the same name with `.json`
//    (runner/failure-json.ts: each step that failed and is no lane with the script's sentence, each
//    lane that failed with the line the script said as it started, its exit code and its result),
//    and says its path in verify's progress file as a `failures` line (PROGRESS_FAILURES; verify
//    reads it and shows each failed test from it, `failures-file.ts`, as of 2026-11-28). The two
//    are written apart: one that
//    cannot be written is said and loses neither the other nor its line. A run that
//    passes, or that a signal stops, writes nothing, and a wrong BFLOO_TEST_WORKERS,
//    BFLOO_TEST_POSTGRES_VERSIONS or BFLOO_TEST_LANE, a `--parallel`, `--reporter` or
//    `--reporter-outfile` flag, a suite for every major declared outside a spec file or in a
//    `*.docker.spec.ts` one, or no spec file ends the run with a message and writes no log.
// Exit codes: 0 every test passed (or a part was asked for, one major or one lane, and it has
// nothing to run); 1 a test failed, or the build, the built binary's start, PostgreSQL, a wrong
// BFLOO_TEST_WORKERS, BFLOO_TEST_POSTGRES_VERSIONS or BFLOO_TEST_LANE, a `--parallel`,
// `--reporter` or `--reporter-outfile` flag or a suite for every major declared outside a spec file or in a
// container-lane one did; 128 and the signal's
// number when one stopped the run; another, the first failed lane's `bun test` code. A lane whose
// `bun test` exits 0 but prints no summary of its run (`Ran N tests across M files.`, or the line
// that says a test name pattern matched nothing) is a failed lane with code 1: that is how a lane
// a test ended with `process.exit(0)` looks, the files after that test never run. So is a lane
// whose `bun test` exits 0 while its report names a failure, which Bun's exit code would hide.
//
// The first line turns off Bun's own `.env` loading for this script: without it, Bun would read
// the folder's `.env` into this process, and the environment handed to `bun test` would carry it

import type { Subprocess } from 'bun';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BINARY_VARIABLE,
  CONTAINER_LANE,
  COUNT_ONLY_VARIABLE,
  imagesFrom,
  LANE_VARIABLE,
  laneLineOf,
  laneOfPass,
  NOTES_VARIABLE,
  OPT_IN_LOG_VARIABLE,
  POSTGRES_SKIPPED_VARIABLE,
  POSTGRES_VARIABLE,
  type PostgresMajor,
  type PostgresServer,
  PRIMARY_MAJOR,
  PROGRESS_FAILURE_LOG,
  PROGRESS_FAILURES,
  PROGRESS_FILES,
  PROGRESS_LANE,
  QUICK_LANE,
  SKIP_LOG_VARIABLE,
  TLS_SKIPPED_VARIABLE,
  VERSIONS_VARIABLE,
  WAITING_LOG_VARIABLE,
  WORKERS_VARIABLE
} from './harness-env.ts';
import { packageName } from './package-name.ts';
import { noteProgress } from './progress-notes.ts';
import {
  dockerProblem,
  hasStopped,
  lastLines,
  pullImage,
  removeRunContainers,
  requireMajor,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './runner/container.ts';
import { type DockerGuard, makeDockerGuard, withFirstOnPath } from './runner/docker-guard.ts';
import { testEnvironment } from './runner/environment.ts';
import { writeFailuresJson } from './runner/failure-json.ts';
import {
  commitOf,
  type FailureLog,
  type LogStep,
  rootOf,
  writeFailureLog
} from './runner/failure-log.ts';
import { endedEarly } from './runner/lane-end.ts';
import { laneResultOf, namesFailure } from './runner/lane-result.ts';
import {
  binaryPath,
  findPostgresSpecs,
  findSpecFiles,
  holdsBinarySpec,
  inCi,
  laneFlagProblem,
  lanesOf,
  optInReport,
  parallelProblem,
  POSTGRES_DOCKERFILE,
  reporterProblem,
  runName,
  selectFiles,
  skipReport,
  splitArguments,
  testCommand,
  workerCount
} from './runner/plan.ts';
import { type Certificates, makeCertificates, opensslProblem } from './runner/tls.ts';
import {
  countFiles,
  everyInContainerLaneProblem,
  everyOutsideProblem,
  findEverySpecs,
  flagsOfPass,
  laneOf,
  nothingToRunNote,
  type Pass,
  planPasses,
  primaryOnlyNote,
  versionsOf,
  waitingReport
} from './runner/versions.ts';

// The signals the script passes on to what it runs, and stops on while PostgreSQL starts
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// The exit code for each, 128 and the signal's number, as a shell gives it
const SIGNAL_CODES: Record<(typeof SIGNALS)[number], number> = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143
};

// Whether a signal has reached the script: the run is being stopped, so no lane starts after it,
// and the exit code stays the signal's
let stopped = false;

// The command the script is running now, if any, which a signal is passed on to
let current: Subprocess | undefined;

// Notes a signal as the run's stop, and passes it on to the command running now. Registered for
// every signal for the whole run (except while PostgreSQL starts, see `stopStarting`), so one that
// arrives between two commands, or while the guard or the container is being made or removed,
// still lets the script reach its `finally`: a signal sent to this script alone (as `verify` sends
// one on Ctrl+C, through `bun run`) would otherwise end it and leave what it started behind
const forward = (signal: (typeof SIGNALS)[number]) => {
  stopped = true;
  process.exitCode = SIGNAL_CODES[signal];
  current?.kill(signal);
};

// Hands the signals to `forward`, or takes them back from it
const forwardSignals = (on: boolean) => {
  for (const signal of SIGNALS) {
    if (on) {
      process.on(signal, forward);
    } else {
      process.off(signal, forward);
    }
  }
};

// Shows a command's stream on the script's own as it writes, and keeps each piece, in the order the
// pieces came from both streams, for the failure log
async function tee(
  stream: ReadableStream<Uint8Array>,
  to: NodeJS.WriteStream,
  pieces: string[]
): Promise<void> {
  // Each chunk shown as it comes, and decoded for the log, a character cut between two chunks held
  // for the next
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    to.write(chunk);
    pieces.push(decoder.decode(chunk, { stream: true }));
  }
  pieces.push(decoder.decode());
}

// Runs a command with this script's output, which it also keeps; a signal the script receives while
// it runs is passed on to it (`forward`). Its output is a pipe the script reads, so Bun prints it
// plain, as under `verify`
async function runForwarding(command: string[], env: Record<string, string | undefined>) {
  // 1. The command, its output read by the script, noted as the one a signal goes to
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdin: 'inherit',
    stdout: 'pipe',
    stderr: 'pipe'
  });
  current = child;

  // 2. Both streams shown and kept as the command writes: one left unread would stall it
  const pieces: string[] = [];
  await Promise.all([
    tee(child.stdout, process.stdout, pieces),
    tee(child.stderr, process.stderr, pieces)
  ]);

  // 3. Its exit code once it ends, no longer the one a signal goes to. Ended by a signal, the
  // command reports 128 and the signal's number
  const exitCode = await child.exited;
  current = undefined;
  return { exitCode, output: pieces.join('') };
}

// How long the built binary's first run may take, in milliseconds: generous, as the first launch of
// a freshly built binary is the slow one, and only there to end a hang (as of 2026-11-12)
const WARM_UP_LIMIT = 60_000;

// Runs the built binary once with `--version`, its output not shown, and says whether it started
// and exited with 0 within the limit, with what it printed for the failure log; a signal the script
// receives meanwhile stops it (`forward`)
async function binaryStarts(
  binary: string,
  env: Record<string, string | undefined>
): Promise<{ started: boolean; output: string }> {
  // Runs it; a program that can't be launched counts as one that did not start
  try {
    const child = Bun.spawn([binary, '--version'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: WARM_UP_LIMIT,
      killSignal: 'SIGKILL'
    });
    current = child;

    // Starting means exit code 0, not a kill by the limit or another signal; what it printed is
    // kept, never shown
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);
    return { started: code === 0, output: out + err };
  } catch (error) {
    return { started: false, output: error instanceof Error ? error.message : String(error) };
  } finally {
    current = undefined;
  }
}

// Ends the script at once, with the signal's exit code, when a signal has stopped the run
function exitIfStopped() {
  if (stopped) {
    process.exit(process.exitCode);
  }
}

// The package's folder, where the script runs
const folder = process.cwd();

// Whether the run only counts its files (COUNT_ONLY_VARIABLE is `1`): it announces them and ends
// before it builds, pulls, starts a container or runs a test
const countOnly = process.env[COUNT_ONLY_VARIABLE] === '1';

// The environment the build and the tests get: this script's, as `testEnvironment` makes it
const env = testEnvironment(process.env);

// 0. What the run is asked to do, checked before anything starts: how many workers the quick lane
// gets, which PostgreSQL majors it takes, which spec files the person's filters select, the lane
// of each, and from them the passes over the majors and the files each runs. A wrong number of
// workers or a wrong version, filters that select no file, and a suite for every major declared
// outside a spec file or in a container-lane one, end the run here, before a build or a container
const workers = workerCount(process.env[WORKERS_VARIABLE], availableParallelism());
if ('problem' in workers) {
  console.error(workers.problem);
  process.exit(1);
}
// The person's arguments told apart: the path filters that select files, and the flags for `bun test`
const { filters, flags } = splitArguments(process.argv.slice(2));
// A `--parallel` among them would reach both lanes: the harness sets the workers itself
const parallel = parallelProblem(flags);
if (parallel !== undefined) {
  console.error(parallel);
  process.exit(1);
}
// A `--reporter` or one of its options would replace the JUnit report each lane is asked for
const reporter = reporterProblem(flags);
if (reporter !== undefined) {
  console.error(reporter);
  process.exit(1);
}
// A flag that would add files to a lane, or keep its files less apart, would undo the lanes
const laneFlag = laneFlagProblem(flags);
if (laneFlag !== undefined) {
  console.error(laneFlag);
  process.exit(1);
}
// The PostgreSQL majors the run takes: a whole run all four, a run given a path or `-t` the primary
const chosen = versionsOf(process.env[VERSIONS_VARIABLE], filters, flags);
if ('problem' in chosen) {
  console.error(chosen.problem);
  process.exit(1);
}
// The lane the run takes: both, or the quick lane or the container lane alone
const chosenLane = laneOf(process.env[LANE_VARIABLE]);
if ('problem' in chosenLane) {
  console.error(chosenLane.problem);
  process.exit(1);
}
// The spec files the filters select, split by the lane each runs in
const lanes = lanesOf(selectFiles(findSpecFiles(folder), filters, folder));
if (lanes.quick.length + lanes.container.length === 0) {
  console.error(
    filters.length === 0
      ? 'This package has no spec files under src/.'
      : `No spec file matches ${filters.map((filter) => `'${filter}'`).join(', ')}.`
  );
  process.exit(1);
}
// The files that need PostgreSQL
const postgresSpecs = findPostgresSpecs(folder);
// Among them, any that is no spec yet declares a suite for every major: the other majors' passes
// are found by spec files alone
const everyOutside = findEverySpecs(
  folder,
  postgresSpecs.filter((path) => !path.endsWith('.spec.ts'))
);
if (everyOutside.length > 0) {
  console.error(everyOutsideProblem(everyOutside));
  process.exit(1);
}
// Among the selected container-lane files, any that holds a suite for every major: only the quick
// lane runs on the other majors, so it would silently run on the primary major only
const everyInContainerLane =
  postgresSpecs.length > 0 ? findEverySpecs(folder, lanes.container) : [];
if (everyInContainerLane.length > 0) {
  console.error(everyInContainerLaneProblem(everyInContainerLane));
  process.exit(1);
}
// The selected quick-lane files that hold a suite for every major (a package with no PostgreSQL
// file has none)
const everySpecs = postgresSpecs.length > 0 ? findEverySpecs(folder, lanes.quick) : [];
// The passes: which majors run which files in the lane the run takes, a pass with none left out
const passes = planPasses(chosen.majors, lanes, everySpecs, chosenLane.lane);
if (passes.length === 0) {
  // A note, not an error: a part of the run (one major, one lane) that has nothing to run
  // succeeds, and announces its 0 files, as `verify`'s count requires every package to announce
  console.log(nothingToRunNote(chosen.majors, chosenLane.lane));
  announceFiles(0);
  process.exit(0);
}

// How many workers the quick lane gets, taken out of the checked `workers` for the functions below
const quickWorkers = workers.workers;

// The steps the run took (the build, the lanes), each with how it ended, for the log of a failed run
const steps: LogStep[] = [];

// Writes the log of the run, and beside it the JSON of its failures, if any step failed and no
// signal stopped it, notes each path for `verify` when it asked (PROGRESS_VARIABLE), and says where
// the log is: the script's last line. The two are written apart, so one that cannot be written
// loses neither the other nor its line. `verify` reads the JSON's line and the JSON
// (`failures-file.ts`, as of 2026-11-28)
function reportFailure() {
  // 1. A run that passed writes nothing, one a signal stopped is not a failure, and a count only
  // run leaves no log of its own, as it runs nothing
  if (countOnly || stopped || steps.every((step) => step.exitCode === 0)) {
    return;
  }

  // 2. What both are written from, and the root of the repository's logs folder
  const root = rootOf(folder);
  const log: FailureLog = {
    date: new Date(),
    pid: process.pid,
    packageName: packageName(folder),
    folder,
    commit: commitOf(folder),
    workers: steps.some((step) => step.name.startsWith(QUICK_LANE)) ? quickWorkers : undefined,
    flags,
    steps
  };

  // 3. The JSON of the failures, its path noted for `verify`; a failure to write it is said and
  // changes nothing else
  const failures = writeFailuresJson(root, log);
  if ('problem' in failures) {
    console.error(`The failures of this failed run could not be written: ${failures.problem}`);
  } else {
    noteProgress(log.packageName, PROGRESS_FAILURES, failures.path);
  }

  // 4. The log, its path noted for `verify` and said last; a failure to write it is said and
  // changes nothing else
  const written = writeFailureLog(root, log);
  if ('problem' in written) {
    console.error(`The log of this failed run could not be written: ${written.problem}`);
    return;
  }
  noteProgress(log.packageName, PROGRESS_FAILURE_LOG, written.path);
  console.error(`Log of this failed run: ${written.path}`);
}

// Ends the run with a failure no test caused (the build, Docker in CI, PostgreSQL's start): the
// message said, then the log, whose path is the last line; the message is also the step's sentence
// in the JSON of the failures
function endFailed(step: LogStep, message: string, code: number): never {
  console.error(message);
  steps.push({ ...step, sentence: message, output: `${step.output}${message}\n` });
  reportFailure();
  process.exit(code);
}

// The signals passed on to whatever the script runs, from here on
forwardSignals(true);

// 1. A package with binary specs: the binary built once, with the package's own build, run once so
// no test pays for its slow first launch, and named for the specs; a failed build, or a binary
// that doesn't start, ends the run, and so does a signal. A count only run builds nothing, and so
// does a run none of whose planned files is a binary spec (another major's, another lane's)
if (
  !countOnly &&
  holdsBinarySpec(passes.flatMap(({ files }) => [...files.quick, ...files.container]))
) {
  const build = [process.execPath, 'run', 'build'];
  const built = await runForwarding(build, env);
  exitIfStopped();
  if (built.exitCode !== 0) {
    endFailed(
      { name: 'Build', command: build, exitCode: built.exitCode, output: built.output },
      'The build failed, so the binary specs have no binary to run.',
      built.exitCode > 128 ? built.exitCode : 1
    );
  }
  const binary = binaryPath(folder, process.platform);
  const started = await binaryStarts(binary, env);
  exitIfStopped();
  if (!started.started) {
    endFailed(
      { name: 'Built binary', command: [binary, '--version'], exitCode: 1, output: started.output },
      "The built binary didn't start, so the binary specs have no binary to run.",
      1
    );
  }
  env[BINARY_VARIABLE] = binary;
}

// The run's name, which labels its container; set once the script starts PostgreSQL
let run: string | undefined;

// What the run skips, why, and the file describePostgres logs the suites in; set when it skips
// the suites that need PostgreSQL, or those that need its TLS
let skipping: { kind: 'postgres' | 'tls'; reason: string; log: string } | undefined;

// Marks the run as skipping the PostgreSQL suites, or the TLS ones, with why, and makes the file
// describePostgres logs them in
const skip = (kind: 'postgres' | 'tls', reason: string) => {
  const log = join(mkdtempSync(join(tmpdir(), 'bfloo-test-skips-')), 'skipped.txt');
  env[kind === 'postgres' ? POSTGRES_SKIPPED_VARIABLE : TLS_SKIPPED_VARIABLE] = reason;
  env[SKIP_LOG_VARIABLE] = log;
  skipping = { kind, reason, log };
};

// The file describePostgres logs the suites that wait in, when the run has a pass on a major other
// than the primary, where one can be skipped as waiting
let waitingLog: string | undefined;

// The file describeOptIn logs the opt-in suites it skips in; made by every run that is no count
let optInLog: string | undefined;

// The folder of the run's lane reports (Bun's JUnit reports), made when the first lane is about to
// run, so a count only run, which runs none, makes none
let reportsFolder: string | undefined;

// Says where a lane's JUnit report goes: a file named for the pass's PostgreSQL major and the lane,
// in the run's reports folder (made on the first call). Bun does not make the file's folder, and
// two packages' scripts run at once, so the folder is the run's own, in the system's temp folder
function reportFile(major: PostgresMajor, lane: typeof QUICK_LANE | typeof CONTAINER_LANE): string {
  // 1. The run's folder, made once
  reportsFolder ??= mkdtempSync(join(tmpdir(), 'bfloo-test-reports-'));

  // 2. The file for this pass and lane
  return join(reportsFolder, `pg${major}-${lane === QUICK_LANE ? 'quick' : 'container'}.xml`);
}

// Removes the skip log's folder, the waiting log's, the opt-in log's and the lane reports', their
// suites and reports read or no longer wanted
const removeLogs = () => {
  if (optInLog !== undefined) {
    rmSync(join(optInLog, '..'), { recursive: true, force: true });
  }
  if (skipping !== undefined) {
    rmSync(join(skipping.log, '..'), { recursive: true, force: true });
  }
  if (waitingLog !== undefined) {
    rmSync(join(waitingLog, '..'), { recursive: true, force: true });
  }
  if (reportsFolder !== undefined) {
    rmSync(reportsFolder, { recursive: true, force: true });
  }
};

// Stopped while PostgreSQL starts, the script removes what Docker started for the run before it
// ends, found by the run's label, as a container can exist before its ID reaches the script; once
// the tests run, it forwards the signal to them and removes the container after they end
const stopStarting = (signal: (typeof SIGNALS)[number]) => {
  if (run !== undefined) {
    removeRunContainers(run);
  }
  removeLogs();
  process.exit(SIGNAL_CODES[signal]);
};

// The passes the lanes of step 3 run: every pass of the plan, or the first alone where no Docker
// runs here, as its suites are skipped (and listed once), not skipped again for each major
let toRun: Pass[] = passes;

// What a pass needs to start its server, set where Docker runs here: the machine's name, whether
// the server has TLS, and what is made once for the run's servers (the certificates, the images),
// which the first start makes
let servers:
  | {
      host: string;
      withTls: boolean;
      made?: { images: Record<PostgresMajor, string>; certificates?: Certificates };
    }
  | undefined;

// Starts the server of a pass's major in a container of the run, waits for it, checks its major,
// and describes it to the specs (`BFLOO_TEST_POSTGRES`). The signals stop a start halfway cleanly
// (`stopStarting`), then go back to `forward` for the tests. A failure ends the run, its container
// removed first
async function startServer(major: PostgresMajor): Promise<void> {
  // 1. Only where Docker runs here: the script's own mistake otherwise
  if (servers === undefined || run === undefined) {
    throw new Error('A server was asked for where no Docker runs.');
  }
  const name = run;
  forwardSignals(false);
  for (const signal of SIGNALS) {
    process.on(signal, stopStarting);
  }

  // 2. The server; any failure ends the run, its container gone
  let server: PostgresServer;
  try {
    // 2a. Certificates made once, before the pull so a broken openssl fails the run without waiting
    // for a download, and crashed runs' containers swept once
    if (servers.made === undefined) {
      const certificates = servers.withTls ? makeCertificates() : undefined;
      sweepLeftovers(servers.host);
      servers.made = {
        images: imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8')),
        ...(certificates === undefined ? {} : { certificates })
      };
    }

    // 2b. The pinned image of the major pulled
    const image = servers.made.images[major];
    await pullImage(image);

    // 2c. The container started and waited for, and its major checked against its image's stage
    server = await startPostgres(image, major, name, servers.made.certificates);
    await waitUntilReady(server, () => hasStopped(name));
    await requireMajor(server, major);
  } catch (error) {
    // A container that stopped says why in its last lines, read before it is removed
    const said = hasStopped(name) ? lastLines(name) : '';
    removeRunContainers(name);
    removeLogs();
    endFailed(
      { name: 'PostgreSQL', exitCode: 1, output: '' },
      `PostgreSQL didn't start, so its specs can't run. ` +
        (major === PRIMARY_MAJOR ? '' : `It was the server of PostgreSQL ${major}. `) +
        `${error instanceof Error ? error.message : String(error)}` +
        (said === '' ? '' : `\nIts container's last lines:\n${said}`),
      1
    );
  }

  // 3. Started: the signals handed back to `forward`, for the tests, and the server described for
  // the specs
  for (const signal of SIGNALS) {
    process.off(signal, stopStarting);
  }
  forwardSignals(true);
  env[POSTGRES_VARIABLE] = JSON.stringify(server);
}

// The file `describeOptIn` logs the suites it skips in, for the run's end: made by every run that
// is no count, before any pass starts, whatever the package's specs need
if (!countOnly) {
  optInLog = join(mkdtempSync(join(tmpdir(), 'bfloo-test-opt-in-')), 'opt-in.txt');
  env[OPT_IN_LOG_VARIABLE] = optInLog;
}

// 2. A package whose specs use PostgreSQL: the checks of Docker and openssl, once, and how a pass
// starts its server; or its suites skipped
if (postgresSpecs.length > 0) {
  // What keeps PostgreSQL from starting; in CI, no Docker fails the run, as CI runs every spec
  const problem = dockerProblem();
  if (problem !== undefined && inCi(process.env)) {
    endFailed(
      { name: 'Docker', exitCode: 1, output: '' },
      `${problem}, and CI runs every PostgreSQL spec: the run needs Docker.`,
      1
    );
  }

  // What keeps its TLS from starting, where Docker runs; in CI, no openssl fails the run too
  const tlsProblem = problem === undefined ? opensslProblem() : undefined;
  if (tlsProblem !== undefined && inCi(process.env)) {
    endFailed(
      { name: 'openssl', exitCode: 1, output: '' },
      `${tlsProblem}, and CI runs every TLS spec: the run needs openssl.`,
      1
    );
  }

  // No Docker here: every PostgreSQL suite skipped, and only the first pass run, so the suites are
  // skipped and listed once, not once for each major
  if (problem !== undefined) {
    skip('postgres', problem);
    toRun = passes.slice(0, 1);
  } else {
    // Docker without openssl: the TLS suites skipped
    if (tlsProblem !== undefined) {
      skip('tls', tlsProblem);
    }

    // The run's name, for its containers' label, and what each pass's start needs; the suites that
    // wait are logged where a pass on another major than the primary can skip one
    const host = hostname();
    run = runName(host, process.pid);
    servers = { host, withTls: tlsProblem === undefined };
    if (passes.some(({ major }) => major !== PRIMARY_MAJOR)) {
      waitingLog = join(mkdtempSync(join(tmpdir(), 'bfloo-test-waiting-')), 'waiting.txt');
      env[WAITING_LOG_VARIABLE] = waitingLog;
    }
  }
}

// Notes for `verify`, when it asked (PROGRESS_VARIABLE), how many spec files the run will run, so it
// can count the files done against the total
function announceFiles(count: number) {
  noteProgress(packageName(folder), PROGRESS_FILES, String(count));
}

// Says on stderr, where Bun's own lines go, which lane starts and how many files it runs; returns
// the line, which the lane's step keeps for the JSON of the failures
function sayLane(name: string, count: number, how: string): string {
  const line = laneLineOf(name, count, how);
  console.error(line);
  return line;
}

// The stand-in `docker` the quick lane runs with, made when that lane runs
let guard: DockerGuard | undefined;

// Reads a lane's JUnit report file: its text, or the sentence that says why there is none: Bun
// wrote none (a lane a test ended by exiting the process, a lane whose files all failed to load,
// as of 2026-11-28, Bun 1.4.4), or the file could not be read
function readReport(report: string): { text: string } | { problem: string } {
  // A missing file is the usual case and has its own words; any other failure says what it was
  if (!existsSync(report)) {
    return { problem: 'Bun wrote no report' };
  }
  try {
    return { text: readFileSync(report, 'utf8') };
  } catch (error) {
    return {
      problem: `Bun's report could not be read: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}

// Runs one lane's `bun test` and keeps it as a step, with the exit code it ends with and its
// result (`laneResultOf`: the failed tests its JUnit report names, the files that failed to load,
// what is shown where nothing names the failure). A lane whose `bun test` exits 0 without Bun's
// end-of-run line (`endedEarly`: a test called `process.exit(0)`, so the files after it never ran)
// is a failure, 1, said on stderr and in the step's output for the log, and so is one that exits 0
// while its report names a failure; one a signal stopped is already a stop, so it is left as
// it ended. However the lane's `bun test` ends (passed, failed, crashed, stopped by a signal), a
// `lane` progress line with its file count comes after it, so after every `file` line its workers
// wrote; a lane whose `bun test` could not be started writes none, as none of its files ran
async function runLane(
  name: string,
  line: string,
  command: string[],
  laneEnv: Record<string, string | undefined>,
  files: readonly string[],
  report: string
): Promise<number> {
  // 1. A report left at the lane's path deleted first, so one this lane did not write is never
  // read: a lane `bun test` ends early (a test that exits the process) writes none, and the file
  // would stay as it was; then the lane run, its output shown as it comes. Bun's own output is kept
  // apart: the lane's result is made from it, without the script's sentence, as the result's
  // console is shown under a heading that already says the sentence
  rmSync(report, { force: true });
  const run = await runForwarding(command, laneEnv);
  let { exitCode } = run;
  const bunOutput = run.output;
  let output = bunOutput;

  // 2. The lane's end noted for `verify`, however `bun test` ended
  noteProgress(packageName(folder), PROGRESS_LANE, String(files.length));

  // 3. A lane that ended early with a pass turned into a failure, which says why where the person
  // reads it; the sentence goes into the output the log's step keeps, not into the result's console
  let sentence: string | undefined;
  if (!stopped && endedEarly(exitCode, output, files.length)) {
    sentence = `${name} ended without Bun's summary: a test may have ended the process`;
    console.error(sentence);
    exitCode = 1;
    output = `${output}${output.endsWith('\n') || output === '' ? '' : '\n'}${sentence}\n`;
  }

  // 4. The lane's result, from its report, Bun's own output and its files; a lane that exited 0
  // whose report names a failure is no pass, as Bun's exit code would have hidden it
  const fileReport = readReport(report);
  let result = laneResultOf({ exitCode, files, output: bunOutput, report: fileReport, sentence });
  if (!stopped && exitCode === 0 && namesFailure(result)) {
    sentence = `${name} ended with exit code 0, but Bun's report names a failure`;
    console.error(sentence);
    exitCode = 1;
    output = `${output}${output.endsWith('\n') || output === '' ? '' : '\n'}${sentence}\n`;
    result = laneResultOf({ exitCode, files, output: bunOutput, report: fileReport, sentence });
  }

  // 5. The step, for the log
  steps.push({ name, line, command, exitCode, output, result });
  return exitCode;
}

// Runs one pass: the server of its major started where Docker runs here, then its lanes. The quick
// lane first, with the stand-in `docker` first on its PATH; then, on the primary major's pass, the
// container lane, with the real one, also when the quick lane failed, unless a signal stopped the
// run. Each lane with no file is left out. The stand-in and the pass's container are removed
// however its lanes end, so no more than one server of the run is up at a time.
//
// A lane of another major than the primary's is named for it (`Quick lane, PostgreSQL 17`), in what
// the script says and in the failure log.
//
// A lane whose `bun test` exits 0 but prints no Bun summary counts as failed, with code 1
// (`runLane`).
//
// Returns the first failed lane's exit code, 0 when none failed
async function runPass({ major, files }: Pass): Promise<number> {
  try {
    // 1. The server of the pass's major, where Docker runs here
    if (servers !== undefined) {
      await startServer(major);
    }

    // 2. The quick lane: every file that starts no container, run together by the workers; on
    // another major than the primary, only the tests of its version (`flagsOfPass`)
    let quick = 0;
    if (files.quick.length > 0) {
      const name = laneOfPass(QUICK_LANE, major);
      guard = makeDockerGuard();
      const line = sayLane(
        name,
        files.quick.length,
        `${quickWorkers} ${quickWorkers === 1 ? 'worker' : 'workers'}`
      );
      const report = reportFile(major, QUICK_LANE);
      const command = testCommand(
        process.execPath,
        files.quick,
        flagsOfPass(flags, major),
        report,
        quickWorkers
      );
      quick = await runLane(
        name,
        line,
        command,
        withFirstOnPath(env, guard.folder),
        files.quick,
        report
      );
    }

    // 3. The container lane: the files that start containers, one at a time, so Docker never
    // boots more than one file's containers at once
    let container = 0;
    if (files.container.length > 0 && !stopped) {
      const name = laneOfPass(CONTAINER_LANE, major);
      const line = sayLane(name, files.container.length, 'one at a time');
      const report = reportFile(major, CONTAINER_LANE);
      const command = testCommand(process.execPath, files.container, flags, report);
      container = await runLane(name, line, command, env, files.container, report);
    }
    return quick === 0 ? container : quick;
  } finally {
    // 4. The stand-in and the pass's container gone, so the next pass starts alone
    guard?.remove();
    guard = undefined;
    if (run !== undefined) {
      removeRunContainers(run);
    }
  }
}

// A run given a path or `-t` says it took the primary major only when a selected file holds a suite
// for every major: otherwise no other major could have run, and the note would be noise
if (chosen.defaulted && everySpecs.length > 0) {
  console.error(primaryOnlyNote());
}

// 3. The tests, in passes: each over one PostgreSQL major, in the order of the plan, the primary
// major's first, which runs every selected file as a run on one server always did, then the other
// majors', which run only the suites for every major, in the files that hold one. A failing lane
// does not stop the next pass; the script's exit code is the first failed lane's, or the
// signal's when one stopped the run. The files of every pass are announced once, before the first
// starts, so the total `verify` counts the done files against doesn't move when another pass
// starts
announceFiles(countFiles(toRun));

// A count only run ends here, its files announced as a real run announces them: nothing was built,
// pulled or started, so only the logs the checks above made are left to remove
if (countOnly) {
  removeLogs();
  process.exit(0);
}
try {
  // 3a. Each pass, stopped by a signal or by a script that broke itself; the first failure's code
  let code = 0;
  for (const pass of toRun) {
    if (stopped) {
      break;
    }
    const passed = await runPass(pass);
    code = code === 0 ? passed : code;
  }

  // 3b. The first lane that failed gives the code, unless a signal stopped the run, which keeps
  // the signal's
  if (!stopped) {
    process.exitCode = code;
  }
} catch (error) {
  // 3c. A script that broke itself (a spawn that failed, say) is a failure with no test's name:
  // what it threw goes in the log, and the run ends with code 1 as an uncaught error would
  const said = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(said);
  steps.push({ name: 'The test script', exitCode: 1, sentence: said, output: said });
  process.exitCode = 1;
}

// The suites a log holds, one per line, as logged: a suite a pass over another major skips again
// (the TLS ones) or that waits (every pass) is there once for each pass; none when no suite got as
// far as logging
function suitesLogged(file: string | undefined): string[] {
  return file !== undefined && existsSync(file)
    ? readFileSync(file, 'utf8').split('\n').filter(Boolean)
    : [];
}

// 4. The suites skipped for want of PostgreSQL, or of its TLS, listed by name, as Bun's own summary
// only counts them, and noted for verify's Tests line; then the suites that wait to run on every
// major, apart. Both logs read, then gone. The skipped ones once each here, as `skipReport` counts
// what it is given; the waiting ones are made once by `waitingReport`
const skippedSuites = [...new Set(suitesLogged(skipping?.log))];
// The suites that wait, as logged, read before the logs go
const waitingSuites = suitesLogged(waitingLog);
// The opt-in suites skipped, as logged, read before the logs go
const optInSuites = suitesLogged(optInLog);
removeLogs();

// The list for the person, and the note for verify's Tests line when verify runs the tests
if (skipping !== undefined && skippedSuites.length > 0) {
  const { list, note } = skipReport(skippedSuites, skipping.reason, skipping.kind);
  console.log(`\n${list}`);
  const notes = process.env[NOTES_VARIABLE];
  if (notes !== undefined) {
    appendFileSync(notes, `${note}\n`);
  }
}

// The suites that wait, listed once, each with the TODO that says why
if (waitingSuites.length > 0) {
  console.log(`\n${waitingReport(waitingSuites)}`);
}

// The opt-in suites skipped, listed once each with the variable that runs them, and noted for
// verify's Tests line; no failure, as CI never sets the variables
if (optInSuites.length > 0) {
  const { list, note } = optInReport(optInSuites);
  console.log(`\n${list}`);
  const notes = process.env[NOTES_VARIABLE];
  if (notes !== undefined) {
    appendFileSync(notes, `${note}\n`);
  }
}

// 5. A run that failed leaves its log, whose path is the last line the script prints
reportFailure();
