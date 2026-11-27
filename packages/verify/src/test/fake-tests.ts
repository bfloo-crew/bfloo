// Test only: a stand-in for a package's test script, which main-ci.integration.spec.ts copies into
// a throwaway repository so verify's Tests check runs something it controls: it notes its spec
// files in the progress file as the real script does, prints a line for each passing test, and can
// end with one failing test. It imports nothing of the repository: it runs from the throwaway
// folder. What it does is told by variables: `FAKE_PACKAGES` (how many packages it stands for,
// one after another, one when left out), `FAKE_FILES` (how many spec files each has, one when left
// out), `FAKE_FILE_MS` (how long each takes, none when left out) and `FAKE_ERROR_LINES` (the
// lines of a failing test's error; left out, nothing fails). As the real script does, it only
// announces its files and ends with exit code 0 when `BFLOO_TEST_COUNT_ONLY` is `1`; with
// `FAKE_COUNT_FAILS` also set, that count only run fails instead, announcing nothing. With
// `FAKE_MARK_DIR` set, it writes a `counting` file there as a count only run starts, after which
// it waits `FAKE_COUNT_MS` milliseconds, and a `ran` file as a real run starts

import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The progress file verify gave this run, where the harness's own lines would go
const progressFile = process.env.BFLOO_TEST_PROGRESS;

// A number a variable holds, or the fallback when it holds none
const numberOf = (name: string, fallback: number | undefined) => {
  const value = Number(process.env[name]);
  return process.env[name] === undefined || Number.isNaN(value) ? fallback : value;
};

// Adds a line to the progress file for a package, when verify gave one
const note = (name: string, ...fields: string[]) => {
  if (progressFile !== undefined) {
    appendFileSync(progressFile, `${[name, ...fields].join('\t')}\n`);
  }
};

// Whether this run only counts its files, as verify asks for before the tests in CI
const countOnly = process.env.BFLOO_TEST_COUNT_ONLY === '1';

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

// 1. Each package, one after another as `bun run --workspaces` runs them
const packages = numberOf('FAKE_PACKAGES', 1) ?? 1;
// How many spec files each package runs
const files = numberOf('FAKE_FILES', 1) ?? 1;
for (let each = 1; each <= packages; each += 1) {
  // The package this run stands for, as the progress file's first column
  const name = `@bfloo/fake-${each}`;

  // 2. The run starts: how many files it will run is announced before the first
  note(name, 'files', String(files));

  // 3. Each spec file: some time, a line for a passing test on standard output, where a tool's own
  // output goes, and the notes of its test and of its end; a count only run runs none
  for (let index = 0; index < (countOnly ? 0 : files); index += 1) {
    await Bun.sleep(numberOf('FAKE_FILE_MS', 0) ?? 0);
    console.log(`(pass) tool output of file ${index + 1}`);
    note(name, 'test');
    note(name, 'file');
  }
}

// 4. A failure, when asked: its lane's line, its file, its error and its name, the counts, and a
// log of the run, which the progress file names
const errorLines = numberOf('FAKE_ERROR_LINES', undefined);
if (errorLines !== undefined && !countOnly) {
  console.error('Quick lane, PostgreSQL 18: 3 spec files, 4 workers');
  console.error('src/a.unit.spec.ts:');
  for (let line = 1; line <= errorLines; line += 1) {
    console.error(`error line ${line}`);
  }
  console.error('(fail) thing > fails here [0.12ms]');
  console.error(' 1 pass\n 1 fail\nRan 2 tests across 1 file. [5.00ms]');
  const log = join(import.meta.dirname, 'failure.log');
  writeFileSync(log, 'THE WHOLE LOG\nof the failed run\n');
  note('@bfloo/fake-1', 'failure-log', log);
  // eslint-disable-next-line no-restricted-properties -- this file is an entry point: a program
  process.exitCode = 1;
}
