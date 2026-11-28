// Reading the JSON of a failed run's failures from its text: a whole valid file read back field
// for field, and each field, and the version, refused with the field named when it is of the wrong
// shape

import { describe, expect, test } from 'bun:test';

import { FAILURES_FILE_VERSION, type FailuresFile, failuresFrom } from './failures-file.ts';

// A file that holds every field of the shape, each kind of value it may hold once
const WHOLE: FailuresFile = {
  version: 1,
  package: { name: '@bfloo/cli', folder: 'packages/cli' },
  steps: [{ name: 'Build', exitCode: 2, sentence: 'The build failed.' }],
  lanes: [
    {
      name: 'Quick lane, PostgreSQL 17',
      line: 'Quick lane, PostgreSQL 17: 2 spec files, 8 workers',
      exitCode: 1,
      failed: [
        {
          file: 'src/a.unit.spec.ts',
          line: 4,
          describes: ['outer', 'inner'],
          name: 'breaks here',
          type: 'AssertionError',
          message: 'expect(received).toBe(expected)',
          text: 'error: expect(received).toBe(expected)\n    at src/helper.ts:9:21',
          place: { file: 'src/helper.ts', line: 9, column: 21 }
        },
        {
          file: 'src/b.unit.spec.ts',
          line: null,
          describes: [],
          name: '(unnamed)',
          type: 'Error',
          message: null,
          text: '',
          place: null
        }
      ],
      loadFailures: [{ file: 'src/c.unit.spec.ts', text: '# Unhandled error between tests' }],
      unhandled: [{ file: 'src/d.unit.spec.ts', text: 'error: late' }],
      noTests: ['src/e.unit.spec.ts'],
      reportProblem: 'Bun wrote no report',
      sentence: 'The lane ended without Bun’s summary',
      console: 'src/f.docker.spec.ts:',
      notes: ['Bun wrote no report for this lane.']
    }
  ]
};

// The file as a plain value, which a test changes at a path before it is written as text
function copy(): Record<string, unknown> {
  const text: unknown = JSON.parse(JSON.stringify(WHOLE));
  if (typeof text !== 'object' || text === null || Array.isArray(text)) {
    throw new Error('the file is no object');
  }
  return Object.fromEntries(Object.entries(text));
}

// Reads a value as the text of a file
function read(value: unknown) {
  return failuresFrom(JSON.stringify(value));
}

// Changes a copy of the file with `change`, and reads it
function readChanged(change: (file: Record<string, unknown>) => void) {
  const file = copy();
  change(file);
  return read(file);
}

// The first lane's object of a copy, to change
function laneOf(file: Record<string, unknown>): Record<string, unknown> {
  const lanes = file.lanes;
  const lane = Array.isArray(lanes) ? lanes[0] : undefined;
  if (typeof lane !== 'object' || lane === null) {
    throw new Error('the file has no lane');
  }
  return Object.fromEntries(Object.entries(lane));
}

// A copy with the first lane replaced by itself with `fields` set
function withLane(fields: Record<string, unknown>) {
  return readChanged((file) => {
    file.lanes = [{ ...laneOf(file), ...fields }];
  });
}

// A copy with the first failed test of the first lane replaced by itself with `fields` set
function withTest(fields: Record<string, unknown>) {
  return readChanged((file) => {
    const lane = laneOf(file);
    const failed = Array.isArray(lane.failed) ? lane.failed : [];
    file.lanes = [{ ...lane, failed: [{ ...failed[0], ...fields }, failed[1]] }];
  });
}

describe('failuresFrom', () => {
  test('reads a whole file, every field as written', () => {
    expect(read(WHOLE)).toEqual({ failures: WHOLE });
  });

  test('reads a file that failed no step and no lane', () => {
    const file = { ...WHOLE, steps: [], lanes: [] };

    expect(read(file)).toEqual({ failures: file });
  });

  test('leaves out a field the shape does not name', () => {
    expect(read({ ...WHOLE, extra: 1, package: { ...WHOLE.package, more: true } })).toEqual({
      failures: WHOLE
    });
  });

  test('says the version it reads', () => {
    expect(FAILURES_FILE_VERSION).toBe(1);
  });

  test.each([
    ['another version', { ...WHOLE, version: 2 }, 'version 2'],
    ['version 0', { ...WHOLE, version: 0 }, 'version 0'],
    ['a version that is no number', { ...WHOLE, version: '1' }, 'version none'],
    ['no version', { ...WHOLE, version: undefined }, 'version none']
  ])('refuses %s, saying it', (_name, file, words) => {
    expect(read(file)).toEqual({
      problem: `is of ${words}, and only version 1 can be read`
    });
  });

  test.each([
    ['text that is not JSON', 'not json'],
    ['an empty text', '']
  ])('refuses %s', (_name, text) => {
    const read = failuresFrom(text);

    expect('problem' in read && read.problem.startsWith('is not JSON: ')).toBe(true);
  });

  test.each([
    ['a list', '[]'],
    ['null', 'null'],
    ['a number', '3']
  ])('refuses a file that is %s', (_name, text) => {
    expect(failuresFrom(text)).toEqual({ problem: 'the file is not an object' });
  });

  test.each([
    ['no package', (file: Record<string, unknown>) => delete file.package, 'package is not'],
    [
      'a package that is a string',
      (file: Record<string, unknown>) => (file.package = 'cli'),
      'package is not an object'
    ],
    [
      'a package name that is a number',
      (file: Record<string, unknown>) => (file.package = { name: 1, folder: 'x' }),
      'package.name is not a string'
    ],
    [
      'a package folder left out',
      (file: Record<string, unknown>) => (file.package = { name: 'x' }),
      'package.folder is not a string'
    ],
    [
      'steps that are no list',
      (file: Record<string, unknown>) => (file.steps = {}),
      'steps is not a list'
    ],
    ['lanes left out', (file: Record<string, unknown>) => delete file.lanes, 'lanes is not a list'],
    [
      'a step that is no object',
      (file: Record<string, unknown>) => (file.steps = ['Build']),
      'steps[0] is not an object'
    ],
    [
      'a step with no name',
      (file: Record<string, unknown>) => (file.steps = [{ exitCode: 1, sentence: null }]),
      'steps[0].name is not a string'
    ],
    [
      'a step exit code of a fraction',
      (file: Record<string, unknown>) =>
        (file.steps = [{ name: 'Build', exitCode: 1.5, sentence: null }]),
      'steps[0].exitCode is not a whole number'
    ],
    [
      'a step sentence that is a number',
      (file: Record<string, unknown>) =>
        (file.steps = [{ name: 'Build', exitCode: 1, sentence: 7 }]),
      'steps[0].sentence is not a string or null'
    ],
    [
      'a step sentence left out',
      (file: Record<string, unknown>) => (file.steps = [{ name: 'Build', exitCode: 1 }]),
      'steps[0].sentence is not a string or null'
    ]
  ])('refuses %s, naming the field', (_name, change, words) => {
    const found = readChanged((file) => void change(file));

    expect('problem' in found && found.problem).toContain(words);
  });

  test.each([
    ['name', 7, 'lanes[0].name is not a string'],
    ['line', 7, 'lanes[0].line is not a string or null'],
    ['exitCode', '1', 'lanes[0].exitCode is not a whole number'],
    ['failed', null, 'lanes[0].failed is not a list'],
    ['loadFailures', 'x', 'lanes[0].loadFailures is not a list'],
    ['loadFailures', [1], 'lanes[0].loadFailures[0] is not an object'],
    ['loadFailures', [{ file: 'a' }], 'lanes[0].loadFailures[0].text is not a string'],
    ['unhandled', {}, 'lanes[0].unhandled is not a list'],
    ['unhandled', [{ text: 'a' }], 'lanes[0].unhandled[0].file is not a string'],
    ['noTests', 'a', 'lanes[0].noTests is not a list'],
    ['noTests', ['a', 2], 'lanes[0].noTests[1] is not a string'],
    ['reportProblem', 4, 'lanes[0].reportProblem is not a string or null'],
    ['sentence', false, 'lanes[0].sentence is not a string or null'],
    ['console', 4, 'lanes[0].console is not a string or null'],
    ['notes', [null], 'lanes[0].notes[0] is not a string']
  ])('refuses a lane whose %s is wrong (%j)', (key, value, words) => {
    const found = withLane({ [key]: value });

    expect(found).toEqual({ problem: words });
  });

  // A field that may be null is still always there, so one left out is refused
  test('refuses a lane that leaves out a field that may be null', () => {
    const found = readChanged((file) => {
      const { reportProblem: _left, ...rest } = laneOf(file);
      file.lanes = [rest];
    });

    expect(found).toEqual({ problem: 'lanes[0].reportProblem is not a string or null' });
  });

  test.each([
    ['file', 3, 'lanes[0].failed[0].file is not a string'],
    ['line', 0, 'lanes[0].failed[0].line is not a whole number of 1 or more'],
    ['line', 2.5, 'lanes[0].failed[0].line is not a whole number of 1 or more'],
    ['line', '4', 'lanes[0].failed[0].line is not a whole number of 1 or more'],
    ['describes', 'outer', 'lanes[0].failed[0].describes is not a list'],
    ['describes', ['a', 1], 'lanes[0].failed[0].describes[1] is not a string'],
    ['name', null, 'lanes[0].failed[0].name is not a string'],
    ['type', undefined, 'lanes[0].failed[0].type is not a string'],
    ['message', 5, 'lanes[0].failed[0].message is not a string or null'],
    ['text', null, 'lanes[0].failed[0].text is not a string'],
    ['place', 'x', 'lanes[0].failed[0].place is not an object'],
    ['place', { file: 'a', line: 1 }, 'lanes[0].failed[0].place.column is not a whole number'],
    ['place', { file: 4, line: 1, column: 1 }, 'lanes[0].failed[0].place.file is not a string'],
    ['place', { file: 'a', line: 0, column: 1 }, 'lanes[0].failed[0].place.line is not a whole']
  ])('refuses a failed test whose %s is wrong (%j)', (key, value, words) => {
    const found = withTest({ [key]: value });

    expect('problem' in found && found.problem).toContain(words);
  });

  test('refuses a failed test that is no object, naming its place in the list', () => {
    const found = withLane({ failed: [WHOLE.lanes[0]?.failed[0], 'x'] });

    expect(found).toEqual({ problem: 'lanes[0].failed[1] is not an object' });
  });

  test('names the first field that is wrong, in the order the shape lists them', () => {
    const found = readChanged((file) => {
      file.steps = [{ name: 1 }];
      file.lanes = 'x';
    });

    expect(found).toEqual({ problem: 'steps[0].name is not a string' });
  });
});
