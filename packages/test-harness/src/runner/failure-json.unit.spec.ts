// What the JSON of a failed run's failures says (runner/failure-json.ts), for a result of each kind
// and for a step that is no lane: made from values alone, no Bun and no disk

import { describe, expect, test } from 'bun:test';

import { FAILURES_VERSION, failuresOf } from './failure-json.ts';
import { type FailureLog, type LogStep } from './failure-log.ts';
import { type LaneResult } from './lane-result.ts';

// A result with the given fields and nothing else to say
function resultWith(fields: Partial<LaneResult>): LaneResult {
  return {
    failed: [],
    loadFailures: [],
    unhandled: [],
    noTests: [],
    reportProblem: undefined,
    sentence: undefined,
    console: undefined,
    notes: [],
    ...fields
  };
}

// A failed test of a report, as the reader makes it, whose fields the test may change
function failedTest(
  fields: Partial<LaneResult['failed'][number]> = {}
): LaneResult['failed'][number] {
  return {
    file: 'src/a.unit.spec.ts',
    line: 4,
    describes: ['outer', 'inner'],
    name: 'breaks here',
    type: 'AssertionError',
    message: 'expect(received).toBe(expected)',
    text: 'error: expect(received).toBe(expected)\n    at src/a.unit.spec.ts:9:21',
    place: { file: 'src/a.unit.spec.ts', line: 9, column: 21 },
    ...fields
  };
}

// A lane that failed with the given result
function laneWith(result: LaneResult, fields: Partial<LogStep> = {}): LogStep {
  return {
    name: 'Quick lane',
    line: 'Quick lane: 2 spec files, 8 workers',
    command: ['bun', 'test'],
    exitCode: 1,
    output: 'what it printed\n',
    result,
    ...fields
  };
}

// A log of a run with the given steps, in a package two folders below the root
function logWith(steps: LogStep[], folder = '/repo/packages/cli'): FailureLog {
  return {
    date: new Date('2026-11-28T10:00:00Z'),
    pid: 7,
    packageName: '@bfloo/cli',
    folder,
    commit: 'abc1234, clean',
    flags: [],
    steps
  };
}

describe('failuresOf', () => {
  test('says the version, the package and its folder relative to the root', () => {
    const failures = failuresOf('/repo', logWith([laneWith(resultWith({}))]));

    expect(failures.version).toBe(FAILURES_VERSION);
    expect(failures.package).toEqual({ name: '@bfloo/cli', folder: 'packages/cli' });
  });

  test('says the folder is . when the package is the root', () => {
    const failures = failuresOf('/repo', logWith([laneWith(resultWith({}))], '/repo'));

    expect(failures.package.folder).toBe('.');
  });

  test("says a lane's name, line and exit code, and its failed tests with every field", () => {
    const failures = failuresOf(
      '/repo',
      logWith([laneWith(resultWith({ failed: [failedTest()] }))])
    );

    expect(failures.lanes).toEqual([
      {
        name: 'Quick lane',
        line: 'Quick lane: 2 spec files, 8 workers',
        exitCode: 1,
        failed: [
          {
            file: 'src/a.unit.spec.ts',
            line: 4,
            describes: ['outer', 'inner'],
            name: 'breaks here',
            type: 'AssertionError',
            message: 'expect(received).toBe(expected)',
            text: 'error: expect(received).toBe(expected)\n    at src/a.unit.spec.ts:9:21',
            place: { file: 'src/a.unit.spec.ts', line: 9, column: 21 }
          }
        ],
        loadFailures: [],
        unhandled: [],
        noTests: [],
        reportProblem: null,
        sentence: null,
        console: null,
        notes: []
      }
    ]);
  });

  test('says what a report leaves out as null: the line, the message and the place', () => {
    const failures = failuresOf(
      '/repo',
      logWith([
        laneWith(
          resultWith({
            failed: [failedTest({ line: undefined, message: undefined, place: undefined })]
          })
        )
      ])
    );

    expect(failures.lanes[0]?.failed[0]).toMatchObject({ line: null, message: null, place: null });
  });

  test('says the files that failed to load and the errors outside tests, each with its block', () => {
    const loadFailures = [
      { file: 'src/b.unit.spec.ts', text: '# Unhandled error between tests\nx' }
    ];
    const unhandled = [{ file: 'src/a.unit.spec.ts', text: '# Unhandled error between tests\ny' }];

    const failures = failuresOf(
      '/repo',
      logWith([laneWith(resultWith({ loadFailures, unhandled, noTests: ['src/c.unit.spec.ts'] }))])
    );

    expect(failures.lanes[0]).toMatchObject({
      loadFailures,
      unhandled,
      noTests: ['src/c.unit.spec.ts']
    });
  });

  test('says why no report was read, the harness sentence, the console and the notes', () => {
    const failures = failuresOf(
      '/repo',
      logWith([
        laneWith(
          resultWith({
            reportProblem: 'Bun wrote no report',
            sentence: 'Container lane ended without Bun’s summary',
            console: 'src/a.docker.spec.ts:\nboom',
            notes: ['Its console is shown, as it could not be paired.']
          })
        )
      ])
    );

    expect(failures.lanes[0]).toMatchObject({
      reportProblem: 'Bun wrote no report',
      sentence: 'Container lane ended without Bun’s summary',
      console: 'src/a.docker.spec.ts:\nboom',
      notes: ['Its console is shown, as it could not be paired.']
    });
  });

  test('says null for the line of a lane that kept none', () => {
    const failures = failuresOf('/repo', logWith([laneWith(resultWith({}), { line: undefined })]));

    expect(failures.lanes[0]?.line).toBeNull();
  });

  test("says a step that is no lane by its name, exit code and the script's sentence", () => {
    const build: LogStep = {
      name: 'Build',
      command: ['bun', 'run', 'build'],
      exitCode: 2,
      output: 'build output\nThe build failed.\n',
      sentence: 'The build failed.'
    };

    const failures = failuresOf('/repo', logWith([build]));

    expect(failures.steps).toEqual([{ name: 'Build', exitCode: 2, sentence: 'The build failed.' }]);
    expect(failures.lanes).toEqual([]);
  });

  test('says null for the sentence of a step that kept none', () => {
    const failures = failuresOf('/repo', logWith([{ name: 'Docker', exitCode: 1, output: '' }]));

    expect(failures.steps).toEqual([{ name: 'Docker', exitCode: 1, sentence: null }]);
  });

  test('leaves out the steps and lanes that passed', () => {
    const failures = failuresOf(
      '/repo',
      logWith([
        { name: 'Build', exitCode: 0, output: '' },
        laneWith(resultWith({}), { name: 'Container lane', exitCode: 0 }),
        laneWith(resultWith({ failed: [failedTest()] }))
      ])
    );

    expect([failures.steps.length, failures.lanes.map((lane) => lane.name)]).toEqual([
      0,
      ['Quick lane']
    ]);
  });

  test('keeps the order the steps and the lanes ran in', () => {
    const failures = failuresOf(
      '/repo',
      logWith([
        { name: 'Docker', exitCode: 1, output: '' },
        laneWith(resultWith({}), { name: 'Quick lane, PostgreSQL 15' }),
        laneWith(resultWith({}), { name: 'Quick lane' })
      ])
    );

    expect(failures.lanes.map((lane) => lane.name)).toEqual([
      'Quick lane, PostgreSQL 15',
      'Quick lane'
    ]);
  });

  test('is plain JSON: written and read back, it is the same value, strings untouched', () => {
    const odd = 'a name with \u001b[31mcolour\u001b[0m, a tab\t, a lone \ud800 and U+FFFE ￾';

    const failures = failuresOf(
      '/repo',
      logWith([
        { name: 'Build', exitCode: 1, output: '', sentence: odd },
        laneWith(
          resultWith({
            failed: [failedTest({ name: odd, text: odd })],
            reportProblem: odd,
            console: odd
          })
        )
      ])
    );

    expect(JSON.parse(JSON.stringify(failures))).toStrictEqual(failures);
    expect(failures.lanes[0]?.failed[0]?.name).toBe(odd);
  });
});
