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
// suites skipped and a line on standard error naming the failed run's log. It imports only
// verify's words (test-notes.ts), which the repository copy holds beside it. What it does is told
// by variables: `FAKE_FILES` (how many spec files each lane has, one when left out), `FAKE_LANES`
// (how many lanes, one when left out), `FAKE_FILE_MS` (how long each file takes, none when left
// out), `FAKE_ERROR_LINES` (the lines of a failing test's error, in the package
// `FAKE_FAILING_PACKAGE`, the first when left out; left out, nothing fails), `FAKE_FAIL_LANE` (the
// lane the failure sits in, counted from 0, the last when left out), `FAKE_NO_LOG` (a failed
// run whose log the progress file names but that was never written, when set; the log, when
// written, holds an `::endgroup::` line and an `::error` line, which GitHub would act on),
// `FAKE_COMMAND_LINES` (the failing test's error holds the lines
// `::error::x`, `  ::add-mask::x`, `::stop-commands::x` and `::x::`, which GitHub would run, and
// its name holds one, when set), `FAKE_NO_NEWLINE` (the run ends with a last line of standard
// output that has no newline after it, when set), `FAKE_NO_FILE_LINES` (how
// many files of each lane's last die before noting their end, none when left out),
// `FAKE_COUNT_DIFFERS` (how many fewer files than the real run's a count only run announces, none
// when left out) and `FAKE_NO_ANNOUNCE` (the number of a package whose real run, not its count
// only run, announces no files, none when left out). As the real script does, it only announces
// its files and ends with exit code 0 when `BFLOO_TEST_COUNT_ONLY` is `1`; with `FAKE_COUNT_FAILS`
// also set, that count only run fails instead, announcing nothing. With `FAKE_MARK_DIR` set, it
// writes a `counting` file there as a count only run starts, after which it waits
// `FAKE_COUNT_MS` milliseconds, and a `ran` file as a real run starts

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  TEST_CONTAINER_LANE,
  TEST_COUNT_ONLY_VARIABLE,
  TEST_PROGRESS_FAILURE_LOG,
  TEST_PROGRESS_FILE,
  TEST_PROGRESS_FILES,
  TEST_PROGRESS_LANE,
  TEST_PROGRESS_TEST,
  TEST_PROGRESS_VARIABLE,
  TEST_QUICK_LANE
} from '../test-notes.ts';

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
