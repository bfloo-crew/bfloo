// Test only: the JSON of a failed run's failures, which the test script (run.ts) writes beside the
// run's log for `verify` to read (docs/testing/README.md, "The log of a failed run"): what the
// lanes' results say (runner/lane-result.ts) and what each step that failed and is no lane says,
// as plain JSON values, every string as the harness has it. It sits in its own file, beside the
// log's writer (runner/failure-log.ts) which names it and prunes with it, because the two are
// written apart: a JSON that cannot be written never loses the log, nor the other way round
// (runner/failure-json.unit.spec.ts over the writer's output, runner/failure-json.integration.spec.ts
// over files on disk, run.integration.spec.ts over real runs)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import {
  FAILURE_LOG_FOLDER,
  type FailureLog,
  failuresName,
  logName,
  pruneLogs
} from './failure-log.ts';
import type { JunitFailedTest } from './junit.ts';
import type { LaneBlock, LaneResult } from './lane-result.ts';

/** The version of the JSON's shape, which changes when a field is removed or means another thing. */
export const FAILURES_VERSION = 1;

/**
 * The JSON of a failed run's failures, `.test-failures/<the log's name, with the extension .json>`,
 * written only for a failed run, as the log is. Plain JSON values only; a value that may be absent
 * is `null`, never left out, so a reader finds every field. Every string is as the harness has it:
 * control characters and terminal escapes are not removed, so a reader that prints one makes it
 * safe first. Nothing is cut either (a lane's `console` and a block's `text` can be as long as the
 * output was), so a reader that prints one cuts it first. Only steps that failed are in it (a lane
 * that passed has nothing to say).
 *
 * | Field | Value |
 * | --- | --- |
 * | `version` | {@link FAILURES_VERSION}. |
 * | `package.name` | The package's name, such as `@bfloo/cli`. |
 * | `package.folder` | The package's folder, relative to the repository's root with `/` between its parts; `.` when it is the root itself. |
 * | `steps` | The steps that failed and are no lane (the build, the built binary's start, PostgreSQL, Docker or openssl in CI, the script breaking itself), in the order they ran, each an object: |
 * | `steps[].name` | What the step is, such as `Build`. |
 * | `steps[].exitCode` | Its exit code, not 0. |
 * | `steps[].sentence` | The harness's own sentence for it, or `null` when none was kept. |
 * | `lanes` | The lanes that failed, in the order they ran, each an object: |
 * | `lanes[].name` | The lane's name, such as `Quick lane, PostgreSQL 17`. |
 * | `lanes[].line` | The line the script printed as the lane started (`laneLineOf`), or `null` when none was kept. |
 * | `lanes[].exitCode` | The lane's exit code, not 0 (a lane `bun test` ended with 0 without its summary, or whose report names a failure, is 1). |
 * | `lanes[].failed` | The tests the lane's report names as failed, in the report's order, each an object: |
 * | `lanes[].failed[].file` | The spec file, as Bun wrote it: relative to the folder `bun test` ran in (the package's), without a leading `./`. |
 * | `lanes[].failed[].line` | The line of the test's call, or `null` (a failed `beforeAll` or `afterAll`, a crashed worker). |
 * | `lanes[].failed[].describes` | The describes the test is in, outermost first; empty outside any. |
 * | `lanes[].failed[].name` | The test's name; `(unnamed)` for a failed `beforeAll` or `afterAll`. |
 * | `lanes[].failed[].type` | The failure's type, such as `AssertionError` or `TimeoutError`. |
 * | `lanes[].failed[].message` | The failure's message, or `null` when the report has none. |
 * | `lanes[].failed[].text` | The failure's whole text (the error, what it expected and received, its stack frames); empty when the report has none. |
 * | `lanes[].failed[].place` | Where the text's first stack frame says the error happened, `{ file, line, column }` (the file as Bun wrote it, which may be a helper's), or `null` when the text has no frame. |
 * | `lanes[].loadFailures` | The files that failed to load, each `{ file, text }`: the file and the console's whole block for it. Empty when the blocks could not be paired to files for certain. |
 * | `lanes[].unhandled` | The errors Bun printed outside a test under a file that ran, each `{ file, text }` as above. |
 * | `lanes[].noTests` | The files the report lacks with no block of the console's: they registered no test or never ran, a note and never a failure. |
 * | `lanes[].reportProblem` | Why no report was read (`Bun wrote no report`, or `Bun's report could not be read: <why>`), or `null` when it was read. |
 * | `lanes[].sentence` | The harness's own sentence when the lane ended early, or `null`. |
 * | `lanes[].console` | The lane's console but for its passing tests' lines, kept when nothing names the failure, no report was read or the blocks could not be paired; else `null`. |
 * | `lanes[].notes` | Why the console is shown beyond what the other fields say, one sentence each. |
 */
export interface FailuresFile {
  /** {@link FAILURES_VERSION}. */
  version: typeof FAILURES_VERSION;
  /** The package the run was of. */
  package: {
    /** The package's name. */
    name: string;
    /** The package's folder, relative to the repository's root. */
    folder: string;
  };
  /** The steps that failed and are no lane. */
  steps: FailuresStep[];
  /** The lanes that failed. */
  lanes: FailuresLane[];
}

/** A step that failed and is no lane, as the JSON says it (see {@link FailuresFile}). */
export interface FailuresStep {
  /** What the step is. */
  name: string;
  /** Its exit code. */
  exitCode: number;
  /** The harness's sentence for it, or `null`. */
  sentence: string | null;
}

/** A failed test of a lane, as the JSON says it (see {@link FailuresFile}). */
export interface FailuresTest {
  /** The spec file. */
  file: string;
  /** The line of the test's call, or `null`. */
  line: number | null;
  /** The describes the test is in, outermost first. */
  describes: string[];
  /** The test's name. */
  name: string;
  /** The failure's type. */
  type: string;
  /** The failure's message, or `null`. */
  message: string | null;
  /** The failure's whole text. */
  text: string;
  /** Where the error happened, or `null`. */
  place: FailuresPlace | null;
}

/** Where an error happened, as the JSON says it (see {@link FailuresFile}). */
export interface FailuresPlace {
  /** The frame's file, as Bun wrote it. */
  file: string;
  /** The frame's line, from 1. */
  line: number;
  /** The frame's column, from 1. */
  column: number;
}

/** A lane that failed, as the JSON says it (see {@link FailuresFile}). */
export interface FailuresLane {
  /** The lane's name. */
  name: string;
  /** The line the script printed as the lane started, or `null`. */
  line: string | null;
  /** The lane's exit code. */
  exitCode: number;
  /** The tests its report names as failed. */
  failed: FailuresTest[];
  /** The files that failed to load, with the console's block for each. */
  loadFailures: LaneBlock[];
  /** The errors outside tests under files that ran, with the console's block for each. */
  unhandled: LaneBlock[];
  /** The files with no test in the report and no error of their own. */
  noTests: string[];
  /** Why no report was read, or `null`. */
  reportProblem: string | null;
  /** The harness's sentence when the lane ended early, or `null`. */
  sentence: string | null;
  /** The console but for its passing tests' lines, or `null`. */
  console: string | null;
  /** Why the console is shown beyond what the other fields say. */
  notes: string[];
}

// A failed test of a report as the JSON says it: the values the reader may leave undefined are null
function testOf(test: JunitFailedTest): FailuresTest {
  return {
    file: test.file,
    line: test.line ?? null,
    describes: [...test.describes],
    name: test.name,
    type: test.type,
    message: test.message ?? null,
    text: test.text,
    place:
      test.place === undefined
        ? null
        : { file: test.place.file, line: test.place.line, column: test.place.column }
  };
}

// A lane's block as the JSON says it: the file and its text, nothing else the block might hold
function blockOf({ file, text }: LaneBlock): LaneBlock {
  return { file, text };
}

// A lane's result and the step it belongs to as the JSON says the lane
function laneOf(
  step: { name: string; exitCode: number; line?: string },
  result: LaneResult
): FailuresLane {
  return {
    name: step.name,
    line: step.line ?? null,
    exitCode: step.exitCode,
    failed: result.failed.map(testOf),
    loadFailures: result.loadFailures.map(blockOf),
    unhandled: result.unhandled.map(blockOf),
    noTests: [...result.noTests],
    reportProblem: result.reportProblem ?? null,
    sentence: result.sentence ?? null,
    console: result.console ?? null,
    notes: [...result.notes]
  };
}

/**
 * Makes what the JSON says of a failed run: its steps that failed, those that are lanes by their
 * results and the others by their sentences.
 *
 * @param root - The repository's root, which the package's folder is made relative to.
 * @param log - What the log is written from.
 * @returns The value, whole: every field set.
 */
export function failuresOf(root: string, log: FailureLog): FailuresFile {
  // 1. The package's folder, relative to the root with `/` between its parts
  const folder = relative(root, log.folder).split(sep).join('/');

  // 2. The steps that failed, each a lane when it has a result and else a step of the script's
  const failed = log.steps.filter((step) => step.exitCode !== 0);
  const steps: FailuresStep[] = [];
  const lanes: FailuresLane[] = [];
  for (const step of failed) {
    if (step.result === undefined) {
      steps.push({ name: step.name, exitCode: step.exitCode, sentence: step.sentence ?? null });
    } else {
      lanes.push(laneOf(step, step.result));
    }
  }
  return {
    version: FAILURES_VERSION,
    package: { name: log.packageName, folder: folder === '' ? '.' : folder },
    steps,
    lanes
  };
}

/**
 * Writes the JSON of a failed run's failures, beside the run's log, and prunes the folder with the
 * log's rule (a run's log and JSON are one run). It is independent of the log's writer: it neither
 * needs the log nor stops when the log could not be written.
 *
 * @param root - The repository's root, or the package's folder where it is no repository.
 * @param log - What the log is written from.
 * @returns The JSON's path, or why it could not be written: it is a help, so the failure of the run
 * it describes stays the run's failure.
 */
export function writeFailuresJson(
  root: string,
  log: FailureLog
): { path: string } | { problem: string } {
  // 1. The folder, made when it isn't there, and the JSON in it, under the log's name with its own
  // extension; an existing file of the same name is never overwritten
  const folder = join(root, FAILURE_LOG_FOLDER);
  const name = failuresName(logName(log.date, log.packageName, log.pid));
  const path = join(folder, name);
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path, `${JSON.stringify(failuresOf(root, log), null, 2)}\n`, { flag: 'wx' });
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }

  // 2. The folder pruned, after the write, so the new run counts among the newest; pruning is
  // housekeeping, so its failure never turns a written JSON into a problem
  try {
    pruneLogs(folder, name);
  } catch {
    // The next run's prune takes the runs this one left
  }
  return { path };
}
