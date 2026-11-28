// Test only: a stand-in for the test harness's script, `bfloo-test`, which fakeRepository
// (fake-repository.ts) links as the throwaway repository's `node_modules/.bin/bfloo-test`, so each
// stand-in package's `"test": "bfloo-test"` runs it, in that package's folder, as the real one
// runs: the packages run at the same time under `bun run --workspaces`. Its name is the package's
// (package.json), the first column of every progress line it writes. It announces its spec files
// in the progress file (a `files` line, once, as a run starts), then for each lane says the lane's
// line on standard error, and for each spec file prints, on standard error as Bun does, its name
// and a line for its passing test as Bun prints one for a person, notes `test` and `file`, and
// after the lane notes `lane` and its files; in the package that fails, each lane also prints
// Bun's counts and `Ran` line, the failing lane has one failing test after the passing tests of
// its last file, and the run ends, as the harness's does, with a line on standard output about
// suites skipped and a line on standard error naming the failed run's log, and writes the JSON of
// the failures beside the log, named by a `failures` line of the progress file. It imports only
// verify's words (test-notes.ts) and, as a type, the shape of that JSON (failures-file.ts), which
// the repository copy holds beside it. What it does is told
// by variables: `FAKE_FILES` (how many spec files each lane has, one when left out), `FAKE_LANES`
// (how many lanes, one when left out), `FAKE_FILE_MS` (how long each file takes, none when left
// out), `FAKE_ERROR_LINES` (the lines of a failing test's error, in the package
// `FAKE_FAILING_PACKAGE`, the first when left out; left out, nothing fails), `FAKE_FAIL_LANE` (the
// lane the failure sits in, counted from 0, the last when left out), `FAKE_NO_LOG` (a failed
// run whose log the progress file names but that was never written, when set; the log, when
// written, holds an `::endgroup::` line and an `::error` line, which GitHub would act on),
// `FAKE_COMMAND_LINES` (the failing test's error holds the lines `::error::x`, `  ::add-mask::x`,
// `::stop-commands::x` and `::x::`, which GitHub would run, and its name holds one, when set, and
// so do the JSON's strings), `FAKE_FAILURE_KINDS` (what the JSON of the failed run's failures
// holds, as the harness's does (`FailuresFile`, failures-file.ts), a comma list of `test` (the
// failing test, with a place), `load` (a file that failed to load, with the console's block),
// `no-report` (a lane with no report, its sentence and console) and `step` (a step that failed and
// is no lane, the build), `test` when left out), `FAKE_FAILED_TESTS` (how many failing tests the
// `test` kind has, named `fails here`, `fails here 2`, …, one when left out), `FAKE_SOURCE` (the
// failing tests' spec file is written in the package's folder, 30 lines of `source line N`, for
// the report to show the lines around the place, when set), `FAKE_NO_JSON` (a failed run that
// wrote its log and its line of the progress file but no JSON, when set), `FAKE_BAD_JSON` (a JSON
// of a version no reader knows, when set), `FAKE_FENCE_LINES` (the failing test's text in the JSON
// holds a fence of three backticks and one of four, when set), `FAKE_NO_NEWLINE` (the run ends
// with a last line of standard output that has no newline after it, when set),
// `FAKE_NO_FILE_LINES` (how many files of each lane's last die before noting their end, none when
// left out), `FAKE_COUNT_DIFFERS` (how many fewer files than the real run's a count only run
// announces, none when left out) and `FAKE_NO_ANNOUNCE` (the number of a package whose real run, not its count
// only run, announces no files, none when left out). As the real script does, it only announces
// its files and ends with exit code 0 when `BFLOO_TEST_COUNT_ONLY` is `1`; with `FAKE_COUNT_FAILS`
// also set, that count only run fails instead, announcing nothing. With `FAKE_MARK_DIR` set, it
// writes a `counting` file there as a count only run starts, after which it waits
// `FAKE_COUNT_MS` milliseconds, and a `ran` file as a real run starts

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { FailuresFile, FailuresLane } from '../failures-file.ts';
import {
  TEST_COUNT_ONLY_VARIABLE,
  TEST_PROGRESS_FAILURE_LOG,
  TEST_PROGRESS_FAILURES,
  TEST_PROGRESS_FILE,
  TEST_PROGRESS_FILES,
  TEST_PROGRESS_LANE,
  TEST_PROGRESS_TEST,
  TEST_PROGRESS_VARIABLE
} from '../test-notes.ts';
import { TEST_CONTAINER_LANE, TEST_QUICK_LANE } from './lane-names.ts';

// The progress file verify gave this run, where the harness's own lines would go
const progressFile = process.env[TEST_PROGRESS_VARIABLE];

// A number a variable holds, or the fallback when it holds none
const numberOf = (variable: string, fallback: number | undefined) => {
  const value = Number(process.env[variable]);
  return process.env[variable] === undefined || Number.isNaN(value) ? fallback : value;
};

// The package.json of the package this run is in
const manifest: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
// The package's name, which verify tells its lines by
const name =
  typeof manifest === 'object' &&
  manifest !== null &&
  'name' in manifest &&
  typeof manifest.name === 'string'
    ? manifest.name
    : 'unnamed';

// Adds a line to the progress file for this package, when verify gave one
const note = (...fields: string[]) => {
  if (progressFile !== undefined) {
    appendFileSync(progressFile, `${[name, ...fields].join('\t')}\n`);
  }
};

// The line the real script says as a lane starts (`laneLineOf` in the harness), such as
// `Quick lane: 2 spec files, 4 workers`
const laneLine = (lane: string, files: number) =>
  `${lane}: ${files} spec ${files === 1 ? 'file' : 'files'}, 4 workers`;

// The name of a lane, by its place in the run: the quick lane and the container lane, then the same
// two for another major, and so on
const laneName = (index: number) => {
  const lane = index % 2 === 0 ? TEST_QUICK_LANE : TEST_CONTAINER_LANE;
  return index < 2 ? lane : `${lane}, PostgreSQL ${17 + Math.floor(index / 2)}`;
};

// Whether this run only counts its files, as verify asks for before the tests in CI
const countOnly = process.env[TEST_COUNT_ONLY_VARIABLE] === '1';

// How many lanes this run has
const lanes = numberOf('FAKE_LANES', 1) ?? 1;

// How many spec files each lane has
const files = numberOf('FAKE_FILES', 1) ?? 1;

// How many spec files the run has in all
const total = lanes * files;

// The lines the real harness's JSON would hold in a text that GitHub's runner would run as commands
// (`FAKE_COMMAND_LINES`), one of them indented
const COMMAND_TEXT = '::error::x\n  ::add-mask::x\n::stop-commands::x\n::x::';

// Lines that would close a Markdown code block early (`FAKE_FENCE_LINES`): a fence of three
// backticks, and one of four
const FENCE_TEXT = '```\nnot code\n````';

// The JSON of this package's failed run, as the harness's `failuresOf` makes it (`FailuresFile`):
// the kinds of failure `FAKE_FAILURE_KINDS` lists, the failing test and the file that failed to
// load in the failing lane, the lane with no report as a lane of its own, the build as a step
function failuresOf(failingLane: number, errorLines: number, commands: boolean): FailuresFile {
  // 1. The kinds asked for, and the failing lane with nothing in it yet
  const kinds = (process.env.FAKE_FAILURE_KINDS ?? 'test').split(',');
  const quick = laneName(failingLane);
  const lane: FailuresLane = {
    name: quick,
    line: laneLine(quick, files),
    exitCode: 1,
    failed: [],
    loadFailures: [],
    unhandled: [],
    noTests: [],
    reportProblem: null,
    sentence: null,
    console: null,
    notes: []
  };
  const lanesFailed = [lane];

  // 2. A failed test of the lane's last file, with a place, its error's lines as the console has
  // them and, when asked, the lines GitHub would run, in its text, its message and its name
  const spec = `src/lane-${failingLane + 1}-file-${files}.unit.spec.ts`;
  if (kinds.includes('test')) {
    const error = Array.from({ length: errorLines }, (_, index) => `error line ${index + 1}`);
    for (let index = 0; index < (numberOf('FAKE_FAILED_TESTS', 1) ?? 1); index += 1) {
      lane.failed.push({
        file: spec,
        line: 9,
        describes: ['thing'],
        name: `fails here${index === 0 ? '' : ` ${index + 1}`}${commands ? ' ::error::x' : ''}`,
        type: 'AssertionError',
        message: commands ? COMMAND_TEXT : (error[0] ?? null),
        text: [
          ...error,
          ...(commands ? [COMMAND_TEXT] : []),
          ...(process.env.FAKE_FENCE_LINES === undefined ? [] : [FENCE_TEXT]),
          `    at ${spec}:12:21`
        ].join('\n'),
        place: { file: spec, line: 12, column: 21 }
      });
    }
    // The spec file the place names, in the package's folder, for the report's source lines
    if (process.env.FAKE_SOURCE !== undefined) {
      mkdirSync(dirname(spec), { recursive: true });
      writeFileSync(
        spec,
        `${Array.from({ length: 30 }, (_, line) => `source line ${line + 1}`).join('\n')}\n`
      );
    }
  }

  // 3. A file that failed to load, with the console's block for it
  if (kinds.includes('load')) {
    lane.loadFailures.push({
      file: 'src/broken-load.unit.spec.ts',
      text: [
        '# Unhandled error between tests',
        '-------------------------------',
        "error: Cannot find module './nothere.ts' from 'src/broken-load.unit.spec.ts'",
        ...(commands ? [COMMAND_TEXT] : []),
        '-------------------------------'
      ].join('\n')
    });
  }

  // 4. A lane of the container lane that ended with no report, its sentence and the console's lines
  if (kinds.includes('no-report')) {
    lanesFailed.push({
      name: TEST_CONTAINER_LANE,
      line: laneLine(TEST_CONTAINER_LANE, 1),
      exitCode: 1,
      failed: [],
      loadFailures: [],
      unhandled: [],
      noTests: [],
      reportProblem: 'Bun wrote no report',
      sentence: `${TEST_CONTAINER_LANE} ended without Bun's summary: a test may have ended the process`,
      console: ['src/a-exits.docker.spec.ts:', ...(commands ? [COMMAND_TEXT] : [])].join('\n'),
      notes: ["Bun wrote no report for this lane; its output, but for its passing tests' lines:"]
    });
  }

  // 5. A step that failed and is no lane
  const steps = kinds.includes('step')
    ? [{ name: 'Build', exitCode: 1, sentence: 'The build failed: exit code 1' }]
    : [];
  return {
    version: 1,
    package: { name, folder: `packages/${name.replace('@bfloo/', '')}` },
    steps,
    lanes: lanesFailed
  };
}

// Marks this run's start with a file, when asked, for a spec to see which kind of run began; a
// count only run then lasts as long as asked, for a signal to reach verify during it
const markDir = process.env.FAKE_MARK_DIR;
if (markDir !== undefined) {
  writeFileSync(join(markDir, countOnly ? 'counting' : 'ran'), '');
  if (countOnly) {
    await Bun.sleep(numberOf('FAKE_COUNT_MS', 0) ?? 0);
  }
}

// A count only run that fails and announces nothing, when asked: verify must then show no share
if (countOnly && process.env.FAKE_COUNT_FAILS !== undefined) {
  // eslint-disable-next-line no-restricted-properties -- this file is an entry point: a program
  process.exit(1);
}

// 1. The run starts: how many files it will run is announced before the first; a count only run
// announces what it was asked to, which can be fewer than the real run's, and ends there
const announced = countOnly ? total - (numberOf('FAKE_COUNT_DIFFERS', 0) ?? 0) : total;
// Whether this package's real run announces nothing, when asked: verify must then name it
const silent = !countOnly && name === `@bfloo/fake-${numberOf('FAKE_NO_ANNOUNCE', 0) ?? 0}`;
if (announced > 0 && !silent) {
  note(TEST_PROGRESS_FILES, String(announced));
}
if (!countOnly) {
  // 2. Each lane: its line, then each spec file with some time, its name and a line for its
  // passing test on standard error, where Bun prints them, and the notes of its test and of its end
  const errorLines = numberOf('FAKE_ERROR_LINES', undefined);
  const fails =
    errorLines !== undefined && name === `@bfloo/fake-${numberOf('FAKE_FAILING_PACKAGE', 1) ?? 1}`;
  const failingLane = numberOf('FAKE_FAIL_LANE', lanes - 1);
  const dying = numberOf('FAKE_NO_FILE_LINES', 0) ?? 0;
  // Whether the failing test's error holds lines that are workflow commands
  const commands = process.env.FAKE_COMMAND_LINES !== undefined;
  for (let lane = 0; lane < lanes; lane += 1) {
    console.error(laneLine(laneName(lane), files));
    const failing = fails && lane === failingLane;
    for (let index = 0; index < files; index += 1) {
      await Bun.sleep(numberOf('FAKE_FILE_MS', 0) ?? 0);
      console.error(`\nsrc/lane-${lane + 1}-file-${index + 1}.unit.spec.ts:`);
      console.error(`(pass) tool output of file ${index + 1} [0.10ms]`);

      // 2a. The failing lane's last file: after its passing test, a failing one, its error and its
      // name, as Bun prints them
      if (failing && index === files - 1) {
        for (let line = 1; line <= (errorLines ?? 0); line += 1) {
          console.error(`error line ${line}`);
        }
        // Lines GitHub's runner would run as commands, one of them indented, in the error and in
        // the test's name, when asked
        if (commands) {
          console.error('::error::x\n  ::add-mask::x\n::stop-commands::x\n::x::');
        }
        console.error(`(fail) thing > fails here${commands ? ' ::error::x' : ''} [0.12ms]`);
      }
      note(TEST_PROGRESS_TEST);
      // A file that dies leaves no note of its end
      if (index < files - dying) {
        note(TEST_PROGRESS_FILE);
      }
    }

    // 3. In the package that fails, the lane's counts and `Ran` line, as Bun prints them
    if (fails) {
      const tests = files + (failing ? 1 : 0);
      console.error(
        `\n ${files} pass\n ${failing ? 1 : 0} fail\nRan ${tests} tests across ${files} files. [5.00ms]`
      );
    }

    // 4. The lane ended: how many files it was given
    note(TEST_PROGRESS_LANE, String(files));
  }

  // 5. A failed run's log, which the progress file names, the harness's own end-of-run lines (the
  // suites skipped on standard output, the log's path last on standard error, each a moment after
  // the line before, so they reach verify in the order they were written), and its exit code
  if (fails) {
    const log = join(process.cwd(), 'failure.log');
    if (process.env.FAKE_NO_LOG === undefined) {
      writeFileSync(
        log,
        'THE WHOLE LOG\nof the failed run\n::endgroup::\n::error file=a.ts::annotation\n'
      );
    }
    note(TEST_PROGRESS_FAILURE_LOG, log);
    // The JSON of the failures beside the log, and its line; one of a version no reader knows when
    // asked, and none at all when asked (a run that wrote its log and not its results)
    if (process.env.FAKE_NO_JSON === undefined) {
      const json = join(process.cwd(), 'failures.json');
      const failures =
        process.env.FAKE_BAD_JSON === undefined
          ? failuresOf(failingLane ?? lanes - 1, errorLines ?? 0, commands)
          : { version: 2 };
      writeFileSync(json, `${JSON.stringify(failures, null, 2)}\n`);
      note(TEST_PROGRESS_FAILURES, json);
    }
    await Bun.sleep(100);
    console.log('\n1 PostgreSQL suite skipped: Docker isn’t running.');
    await Bun.sleep(100);
    console.error(`Log of this failed run: ${log}`);
    // eslint-disable-next-line no-restricted-properties -- this file is an entry point: a program
    process.exitCode = 1;
  }

  // 6. A last line with no newline after it, when asked
  if (process.env.FAKE_NO_NEWLINE !== undefined) process.stdout.write('last words');
}
