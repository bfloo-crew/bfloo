// The reader of the JSON the test script writes for a failed run (`runner/failure-json.ts` in the
// harness, whose doc comment states its shape): the file read, parsed and narrowed field by field
// at run time, so a file of another version, or with a field of the wrong shape, is refused with
// the reason and never half read. verify can't import the harness's types, as code outside the
// tests never imports the harness, so the shape is written again here, and
// `failures-file.integration.spec.ts` holds it equal to what the harness's own writer makes
// (failures-file.unit.spec.ts over hand-made texts)

import { readFileSync } from 'node:fs';

import { isRecord } from './lockfile.ts';

/** The version of the JSON's shape this reader knows (`FAILURES_VERSION` in the harness). */
export const FAILURES_FILE_VERSION = 1;

/** An error Bun printed outside a test, with the spec file it belongs to. */
export interface FailuresBlock {
  /** The spec file, as the lane lists it. */
  file: string;
  /** The console's whole block for it. */
  text: string;
}

/** Where an error happened, from the first stack frame of its text. */
export interface FailuresPlace {
  /** The frame's file, as Bun wrote it, relative to the package's folder; may be a helper's. */
  file: string;
  /** The frame's line, from 1. */
  line: number;
  /** The frame's column, from 1. */
  column: number;
}

/** A test a lane's report names as failed. */
export interface FailuresTest {
  /** The spec file, relative to the package's folder. */
  file: string;
  /** The line of the test's call, or `null` (a failed `beforeAll`, a crashed worker). */
  line: number | null;
  /** The describes the test is in, outermost first. */
  describes: string[];
  /** The test's name; `(unnamed)` for a failed `beforeAll` or `afterAll`. */
  name: string;
  /** The failure's type, such as `AssertionError`. */
  type: string;
  /** The failure's message, or `null`. */
  message: string | null;
  /** The failure's whole text; empty when the report has none. */
  text: string;
  /** Where the error happened, or `null` when the text has no stack frame. */
  place: FailuresPlace | null;
}

/** A step of the script that failed and is no lane: the build, PostgreSQL, Docker. */
export interface FailuresStep {
  /** What the step is, such as `Build`. */
  name: string;
  /** Its exit code. */
  exitCode: number;
  /** The harness's sentence for it, or `null`. */
  sentence: string | null;
}

/** A lane that failed. */
export interface FailuresLane {
  /** The lane's name, such as `Quick lane, PostgreSQL 17`. */
  name: string;
  /** The line the script printed as the lane started, or `null`. */
  line: string | null;
  /** The lane's exit code. */
  exitCode: number;
  /** The tests its report names as failed, in the report's order. */
  failed: FailuresTest[];
  /** The files that failed to load, each with the console's block for it. */
  loadFailures: FailuresBlock[];
  /** The errors outside tests under files that ran, each with the console's block for it. */
  unhandled: FailuresBlock[];
  /** The files with no test in the report and no error of their own: a note, never a failure. */
  noTests: string[];
  /** Why no report was read (`Bun wrote no report`, …), or `null` when it was read. */
  reportProblem: string | null;
  /** The harness's sentence when the lane ended early, or `null`. */
  sentence: string | null;
  /** The lane's console but for its passing tests' lines, kept when nothing names the failure. */
  console: string | null;
  /** Why the console is shown beyond what the other fields say, one sentence each. */
  notes: string[];
}

/**
 * The JSON of a failed run's failures, as verify reads it: the harness's `FailuresFile`. Strings
 * are the harness's own, so one that is printed is made safe first and, in a long console, cut.
 */
export interface FailuresFile {
  /** {@link FAILURES_FILE_VERSION}. */
  version: typeof FAILURES_FILE_VERSION;
  /** The package the run was of. */
  package: {
    /** The package's name, such as `@bfloo/cli`. */
    name: string;
    /** The package's folder, relative to the repository's root, `.` for the root. */
    folder: string;
  };
  /** The steps that failed and are no lane, in the order they ran. */
  steps: FailuresStep[];
  /** The lanes that failed, in the order they ran. */
  lanes: FailuresLane[];
}

/** A JSON that was read. */
export interface FailuresRead {
  /** What the file says. */
  failures: FailuresFile;
}

/** A JSON that could not be read or was refused. */
export interface FailuresRefused {
  /** Why, in words that follow the file's name, and name the field that is wrong. */
  problem: string;
}

/** What reading the JSON came to: its failures, or why it was refused. */
export type ReadFailures = FailuresRead | FailuresRefused;

// What the narrowing throws from deep inside the walk, for `failuresFrom`, at its edge, to turn
// into a `{ problem }`: the reason, in words
class FailuresRefusal extends Error {}

// Refuses the file, saying where and why
function refuse(where: string, why: string): never {
  throw new FailuresRefusal(`${where} ${why}`);
}

// An object of keys at a place in the file, else a refusal
function recordAt(value: unknown, where: string): Record<string, unknown> {
  return isRecord(value) ? value : refuse(where, 'is not an object');
}

// A field of an object, its place named for the refusal; a field left out is `undefined`
function member(record: Record<string, unknown>, key: string, where: string): [unknown, string] {
  return [record[key], where === '' ? key : `${where}.${key}`];
}

// A string field
function stringAt(record: Record<string, unknown>, key: string, where: string): string {
  const [value, place] = member(record, key, where);
  return typeof value === 'string' ? value : refuse(place, 'is not a string');
}

// A field that is a string or `null`; one left out is refused, as the harness always writes it
function nullableStringAt(
  record: Record<string, unknown>,
  key: string,
  where: string
): string | null {
  const [value, place] = member(record, key, where);
  return value === null || typeof value === 'string'
    ? value
    : refuse(place, 'is not a string or null');
}

// A field that is a whole number, of at least `least` when one is given
function integerAt(
  record: Record<string, unknown>,
  key: string,
  where: string,
  least?: number
): number {
  const [value, place] = member(record, key, where);
  return typeof value === 'number' && Number.isInteger(value) && value >= (least ?? -Infinity)
    ? value
    : refuse(place, `is not a whole number${least === undefined ? '' : ` of ${least} or more`}`);
}

// A field that is such a whole number or `null`
function nullableIntegerAt(
  record: Record<string, unknown>,
  key: string,
  where: string,
  least: number
): number | null {
  // A `null` is the value; anything else must be the number
  return record[key] === null ? null : integerAt(record, key, where, least);
}

// A field that is a list, each item narrowed by `read`, its place named `where.key[index]`
function listAt<T>(
  record: Record<string, unknown>,
  key: string,
  where: string,
  read: (item: unknown, place: string) => T
): T[] {
  const [value, place] = member(record, key, where);
  return Array.isArray(value)
    ? value.map((item: unknown, index) => read(item, `${place}[${index}]`))
    : refuse(place, 'is not a list');
}

// A field that is a list of strings
function stringsAt(record: Record<string, unknown>, key: string, where: string): string[] {
  return listAt(record, key, where, (item, place) =>
    typeof item === 'string' ? item : refuse(place, 'is not a string')
  );
}

// A file and text, a console's block
function blockOf(item: unknown, where: string): FailuresBlock {
  const record = recordAt(item, where);
  return { file: stringAt(record, 'file', where), text: stringAt(record, 'text', where) };
}

// Where an error happened, or null
function placeAt(record: Record<string, unknown>, where: string): FailuresPlace | null {
  const [value, place] = member(record, 'place', where);
  if (value === null) {
    return null;
  }
  const found = recordAt(value, place);
  return {
    file: stringAt(found, 'file', place),
    line: integerAt(found, 'line', place, 1),
    column: integerAt(found, 'column', place, 1)
  };
}

// A failed test of a lane
function testOf(item: unknown, where: string): FailuresTest {
  const record = recordAt(item, where);
  return {
    file: stringAt(record, 'file', where),
    line: nullableIntegerAt(record, 'line', where, 1),
    describes: stringsAt(record, 'describes', where),
    name: stringAt(record, 'name', where),
    type: stringAt(record, 'type', where),
    message: nullableStringAt(record, 'message', where),
    text: stringAt(record, 'text', where),
    place: placeAt(record, where)
  };
}

// A step that failed and is no lane
function stepOf(item: unknown, where: string): FailuresStep {
  const record = recordAt(item, where);
  return {
    name: stringAt(record, 'name', where),
    exitCode: integerAt(record, 'exitCode', where),
    sentence: nullableStringAt(record, 'sentence', where)
  };
}

// A lane that failed
function laneOf(item: unknown, where: string): FailuresLane {
  const record = recordAt(item, where);
  return {
    name: stringAt(record, 'name', where),
    line: nullableStringAt(record, 'line', where),
    exitCode: integerAt(record, 'exitCode', where),
    failed: listAt(record, 'failed', where, testOf),
    loadFailures: listAt(record, 'loadFailures', where, blockOf),
    unhandled: listAt(record, 'unhandled', where, blockOf),
    noTests: stringsAt(record, 'noTests', where),
    reportProblem: nullableStringAt(record, 'reportProblem', where),
    sentence: nullableStringAt(record, 'sentence', where),
    console: nullableStringAt(record, 'console', where),
    notes: stringsAt(record, 'notes', where)
  };
}

/**
 * Reads the JSON of a failed run's failures from its text: parses it and narrows every field of
 * the harness's shape at run time, refusing a version other than {@link FAILURES_FILE_VERSION} and
 * any field of the wrong shape. A field the shape does not name is left out of the result.
 *
 * @param text - The file's text.
 * @returns The failures, or why the text is refused, in words that name the field.
 */
export function failuresFrom(text: string): ReadFailures {
  // 1. The text parsed; a text that is not JSON is refused with the parser's reason
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { problem: `is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }

  // 2. Every field narrowed, the first that is wrong named
  try {
    const root = recordAt(parsed, 'the file');
    if (root.version !== FAILURES_FILE_VERSION) {
      const found = typeof root.version === 'number' ? String(root.version) : 'none';
      return {
        problem: `is of version ${found}, and only version ${FAILURES_FILE_VERSION} can be read`
      };
    }
    const named = recordAt(root.package, 'package');
    return {
      failures: {
        version: FAILURES_FILE_VERSION,
        package: {
          name: stringAt(named, 'name', 'package'),
          folder: stringAt(named, 'folder', 'package')
        },
        steps: listAt(root, 'steps', '', stepOf),
        lanes: listAt(root, 'lanes', '', laneOf)
      }
    };
  } catch (error) {
    if (error instanceof FailuresRefusal) {
      return { problem: error.message };
    }
    throw error;
  }
}

/**
 * Reads the JSON of a failed run's failures from its path.
 *
 * @param path - The file's path, as the progress file names it.
 * @returns The failures, or why the file could not be read or is refused: a sentence that goes
 * after the file's name, such as `could not be read: ENOENT …`.
 */
export function readFailuresFile(path: string): ReadFailures {
  // 1. The file's text; a file that is missing or unreadable is a problem, not a throw
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    return {
      problem: `could not be read: ${error instanceof Error ? error.message : String(error)}`
    };
  }

  // 2. The text narrowed
  return failuresFrom(text);
}
