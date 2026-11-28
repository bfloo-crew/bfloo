// What the stand-in for the test script (fake-tests.ts) writes for a failed run: the JSON of its
// failures, in the harness's shape, of every kind the report shows, named by a `failures` line of
// the progress file beside the `failure-log` line, and the two cases the report's fallback is for,
// a run that wrote no JSON and one whose JSON no reader can take

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess } from '@bfloo/test-harness';

import { type FailuresFile, type ReadFailures, readFailuresFile } from '../failures-file.ts';
import { fakeRepository } from './fake-repository.ts';

// What a failed run of the stand-in left: its exit code, the progress file's `failure-log` and
// `failures` paths (none when the line is missing), the JSON as the reader reads it (none when
// there is no line), and the JSON's own text
interface FailedRun {
  exitCode: number | null;
  log: string | undefined;
  failuresPath: string | undefined;
  read: ReadFailures | undefined;
  text: string;
}

// Runs the stand-in as the first stand-in package's test script, failing, with the variables
// given, and says what it left
async function failedRun(variables: Record<string, string>): Promise<FailedRun> {
  // 1. The stand-in, run in its package's folder as the real script is, with a progress file
  const { root } = fakeRepository();
  const folder = join(root, 'packages', 'fake-1');
  const progress = join(folder, 'progress.txt');
  const run = await runProcess(
    [process.execPath, join(root, 'node_modules', '.bin', 'bfloo-test')],
    {
      cwd: folder,
      env: {
        BFLOO_TEST_PROGRESS: progress,
        FAKE_ERROR_LINES: '2',
        FAKE_FAILING_PACKAGE: '1',
        ...variables
      },
      timeout: 60_000
    }
  );

  // 2. The paths its progress lines name by their word, and the JSON read from the path
  const lines = readFileSync(progress, 'utf8')
    .split('\n')
    .map((line) => line.split('\t'));
  const pathOf = (word: string) => lines.find(([, what]) => what === word)?.[2];
  const failuresPath = pathOf('failures');
  return {
    exitCode: run.exitCode,
    log: pathOf('failure-log'),
    failuresPath,
    read: failuresPath === undefined ? undefined : readFailuresFile(failuresPath),
    text: failuresPath === undefined ? '' : readFileSync(failuresPath, 'utf8')
  };
}

// The failures of a run's JSON, or nothing when it was refused or missing
function failuresOf(run: FailedRun): FailuresFile | undefined {
  return run.read !== undefined && 'failures' in run.read ? run.read.failures : undefined;
}

describe('the stand-in test script, for a failed run', () => {
  test('writes a failed test with a place, its error and its name, by default', async () => {
    const run = await failedRun({});

    expect(failuresOf(run)).toEqual({
      version: 1,
      package: { name: '@bfloo/fake-1', folder: 'packages/fake-1' },
      steps: [],
      lanes: [
        {
          name: 'Quick lane',
          line: 'Quick lane: 1 spec file, 4 workers',
          exitCode: 1,
          failed: [
            {
              file: 'src/lane-1-file-1.unit.spec.ts',
              line: 9,
              describes: ['thing'],
              name: 'fails here',
              type: 'AssertionError',
              message: 'error line 1',
              text: 'error line 1\nerror line 2\n    at src/lane-1-file-1.unit.spec.ts:12:21',
              place: { file: 'src/lane-1-file-1.unit.spec.ts', line: 12, column: 21 }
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
      ]
    });
    expect(run.exitCode).toBe(1);
  });

  test('names the JSON beside the log, in the log’s folder', async () => {
    const run = await failedRun({});

    expect([run.log, run.failuresPath]).toEqual([
      expect.stringMatching(/failure\.log$/),
      expect.stringMatching(/failures\.json$/)
    ]);
  });

  test('writes every kind the report shows when asked: a load failure, no report and a step', async () => {
    const failures = failuresOf(
      await failedRun({ FAKE_FAILURE_KINDS: 'test,load,no-report,step' })
    );

    expect({
      steps: failures?.steps,
      lanes: failures?.lanes.map((lane) => lane.name),
      failed: failures?.lanes[0]?.failed.length,
      load: failures?.lanes[0]?.loadFailures.map((block) => block.file),
      reportProblem: failures?.lanes[1]?.reportProblem,
      sentence: failures?.lanes[1]?.sentence,
      console: failures?.lanes[1]?.console
    }).toEqual({
      steps: [{ name: 'Build', exitCode: 1, sentence: 'The build failed: exit code 1' }],
      lanes: ['Quick lane', 'Container lane'],
      failed: 1,
      load: ['src/broken-load.unit.spec.ts'],
      reportProblem: 'Bun wrote no report',
      sentence: "Container lane ended without Bun's summary: a test may have ended the process",
      console: 'src/a-exits.docker.spec.ts:'
    });
  });

  test('writes a step that failed and no failed test when only the step is asked for', async () => {
    const failures = failuresOf(await failedRun({ FAKE_FAILURE_KINDS: 'step' }));

    expect([failures?.steps.length, failures?.lanes[0]?.failed.length]).toEqual([1, 0]);
  });

  test('puts the lines GitHub would run in the JSON’s strings when asked', async () => {
    const failures = failuresOf(
      await failedRun({ FAKE_COMMAND_LINES: '1', FAKE_FAILURE_KINDS: 'test,load,no-report' })
    );

    expect({
      name: failures?.lanes[0]?.failed[0]?.name,
      text: failures?.lanes[0]?.failed[0]?.text,
      load: failures?.lanes[0]?.loadFailures[0]?.text,
      console: failures?.lanes[1]?.console
    }).toEqual({
      name: 'fails here ::error::x',
      text: 'error line 1\nerror line 2\n::error::x\n  ::add-mask::x\n::stop-commands::x\n::x::\n    at src/lane-1-file-1.unit.spec.ts:12:21',
      load: expect.stringContaining('\n  ::add-mask::x\n'),
      console: 'src/a-exits.docker.spec.ts:\n::error::x\n  ::add-mask::x\n::stop-commands::x\n::x::'
    });
  });

  test('writes the log’s line and no JSON, nor its line, when asked', async () => {
    const run = await failedRun({ FAKE_NO_JSON: '1' });

    expect({ exitCode: run.exitCode, log: run.log, failuresPath: run.failuresPath }).toEqual({
      exitCode: 1,
      log: expect.stringMatching(/failure\.log$/),
      failuresPath: undefined
    });
  });

  test('writes a JSON of a version no reader knows when asked', async () => {
    const run = await failedRun({ FAKE_BAD_JSON: '1' });

    expect(run.read).toEqual({ problem: 'is of version 2, and only version 1 can be read' });
  });

  test('writes nothing of the failures for a package that passed', async () => {
    const run = await failedRun({ FAKE_FAILING_PACKAGE: '2' });

    expect({ exitCode: run.exitCode, log: run.log, failuresPath: run.failuresPath }).toEqual({
      exitCode: 0,
      log: undefined,
      failuresPath: undefined
    });
  });
});
