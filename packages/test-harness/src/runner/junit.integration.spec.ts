// The reader of Bun's JUnit report (runner/junit.ts) over a report this Bun writes, on a throwaway
// project: a failing test, a nested describe, a failed `beforeAll`, a skipped test, a todo, a file
// that registers no test and one that fails to load, and a run with a CI job's variables. It ties
// the reader to the Bun that runs the harness: a Bun whose report changes shape fails here, not in
// a run that reads it

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess } from '../process.ts';
import { tempFolder } from '../temp-folder.ts';
import { project } from '../test/project.fixtures.ts';
import { type JunitReport, readJunit } from './junit.ts';

// A spec with one test of each kind this spec reads: a pass, a failed `toBe`, one in nested
// describes, a skipped test and a todo
const MIXED_SPEC =
  "import { describe, expect, test } from 'bun:test';\n" +
  "test('passes', () => { expect(1).toBe(1); });\n" +
  "test('breaks', () => { expect(1).toBe(2); });\n" +
  "describe('outer', () => { describe('inner', () => {\n" +
  "  test('breaks inside', () => { throw new Error('inside'); });\n" +
  '}); });\n' +
  "test.skip('skipped', () => { expect(1).toBe(1); });\n" +
  "test.todo('todo');\n";

// A spec whose `beforeAll` throws, so Bun reports one case of its own for it
const HOOK_SPEC =
  "import { beforeAll, describe, expect, test } from 'bun:test';\n" +
  "describe('suite', () => {\n" +
  "  beforeAll(() => { throw new Error('hook'); });\n" +
  "  test('never runs', () => { expect(1).toBe(1); });\n" +
  '});\n';

// GitHub's variables as a test lane in a GitHub Actions job has them, made neutral: the commit,
// which every job has, and the run's, from which Bun writes the job's address; `GITHUB_ACTIONS`,
// which the harness takes out, changes nothing in the report
const GITHUB_JOB = {
  GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567',
  GITHUB_RUN_ID: '1',
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: 'owner/repo'
};

// Reads the report at a path, which must be readable: the test fails with the reader's reason when
// it is not
function reportAt(path: string): JunitReport {
  const read = readJunit(readFileSync(path, 'utf8'));
  if ('problem' in read) {
    throw new Error(`the reader refused the report: ${read.problem}`);
  }
  return read.report;
}

// What each failed test of a report is read by, in the order of its file and name: where it is
// (file, describes, name, line), what it is (type) and where it happened (place as `file:line`)
function summariesOf(report: JunitReport) {
  return report.failed
    .map((test) => ({
      file: test.file,
      describes: test.describes,
      name: test.name,
      line: test.line,
      type: test.type,
      place: test.place === undefined ? undefined : `${test.place.file}:${test.place.line}`
    }))
    .sort((a, b) => `${a.file}${a.name}`.localeCompare(`${b.file}${b.name}`));
}

describe('readJunit, over a report Bun wrote on a throwaway project', () => {
  test('tells each failure under its own file, with the facts a run is read by', async () => {
    const folder = project({
      'mixed.spec.ts': MIXED_SPEC,
      'hook.spec.ts': HOOK_SPEC,
      'empty.spec.ts': 'export {};\n',
      'broken.spec.ts': "import './nowhere.ts';\n"
    });
    const report = join(tempFolder(), 'report.xml');

    const run = await runProcess(
      [
        process.execPath,
        'test',
        '--parallel=2',
        '--reporter=junit',
        `--reporter-outfile=${report}`,
        './mixed.spec.ts',
        './hook.spec.ts',
        './empty.spec.ts',
        './broken.spec.ts'
      ],
      { cwd: folder }
    );
    const read = reportAt(report);

    // Bun failed the run, and its report has every file, which of them ran a test told apart: not the
    // file that failed to load, whose error is counted among the failures, nor the one with no test
    expect(run.exitCode).toBe(1);
    expect([...read.files].sort()).toEqual([
      'broken.spec.ts',
      'empty.spec.ts',
      'hook.spec.ts',
      'mixed.spec.ts'
    ]);
    expect([...read.tested].sort()).toEqual(['hook.spec.ts', 'mixed.spec.ts']);
    expect(read.outside).toEqual([
      { file: 'broken.spec.ts', text: expect.stringContaining("Cannot find module './nowhere.ts'") }
    ]);
    expect(read.counts).toEqual({ tests: 7, failures: 4, skipped: 2 });

    // Each failure, under its own file, with its line, describes and place
    expect(summariesOf(read)).toEqual([
      {
        file: 'hook.spec.ts',
        describes: ['suite'],
        name: '(unnamed)',
        line: undefined,
        type: 'Error',
        place: 'hook.spec.ts:3'
      },
      {
        file: 'mixed.spec.ts',
        describes: [],
        name: 'breaks',
        line: 3,
        type: 'AssertionError',
        place: 'mixed.spec.ts:3'
      },
      {
        file: 'mixed.spec.ts',
        describes: ['outer', 'inner'],
        name: 'breaks inside',
        line: 5,
        type: 'Error',
        place: 'mixed.spec.ts:5'
      }
    ]);
  });

  test('tells the failures of a run in a GitHub Actions job, whose report holds the commit', async () => {
    const folder = project({ 'mixed.spec.ts': MIXED_SPEC });
    const report = join(tempFolder(), 'report.xml');

    const run = await runProcess(
      [
        process.execPath,
        'test',
        '--reporter=junit',
        `--reporter-outfile=${report}`,
        './mixed.spec.ts'
      ],
      { cwd: folder, env: GITHUB_JOB }
    );
    const read = reportAt(report);
    const written = readFileSync(report, 'utf8');

    // Bun wrote the job's own facts in the report, and the reader still tells every failure
    expect(run.exitCode).toBe(1);
    expect(written).toContain(
      '<property name="ci" value="https://github.com/owner/repo/actions/runs/1" />'
    );
    expect(written).toContain(`<property name="commit" value="${GITHUB_JOB.GITHUB_SHA}" />`);
    expect(summariesOf(read).map(({ name }) => name)).toEqual(['breaks', 'breaks inside']);
  });

  test('reads a report of a run where every test passed', async () => {
    const folder = project({
      'a.spec.ts':
        "import { expect, test } from 'bun:test';\ntest('fine', () => { expect(1).toBe(1); });\n"
    });
    const report = join(tempFolder(), 'report.xml');

    const run = await runProcess(
      [process.execPath, 'test', '--reporter=junit', `--reporter-outfile=${report}`, './a.spec.ts'],
      { cwd: folder }
    );

    expect(run.exitCode).toBe(0);
    expect(existsSync(report)).toBe(true);
    expect(readJunit(readFileSync(report, 'utf8'))).toMatchObject({
      report: { files: ['a.spec.ts'], failed: [], counts: { tests: 1, failures: 0, skipped: 0 } }
    });
  });
});
