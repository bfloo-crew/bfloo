// The reader of a failed run's JSON (failures-file.ts) over files on disk, and held to the harness
// end to end: the harness's real script runs a throwaway project with a failing test and a file
// that fails to load, and the JSON it leaves, found by the `failures` line of its progress file, is
// read by the reader, so the two cannot drift. The refusals of a file are in
// failures-file.unit.spec.ts, over hand-made texts

import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { PROGRESS_VARIABLE, runProcess, tempFolder } from '@bfloo/test-harness';

import { FAILURES_FILE_VERSION, readFailuresFile } from './failures-file.ts';
import { TEST_PROGRESS_FAILURES } from './test-notes.ts';

// The harness's test script, from this file's own place in the repository
const RUN_SCRIPT = join(import.meta.dir, '..', '..', 'test-harness', 'src', 'run.ts');

// How long a test that runs the script may take, in milliseconds, as the harness's own run specs
// give theirs (as of 2026-11-28): above the 30 s the script's run may take, so the run's own
// message says what it was doing before Bun's does
const SLOW = 35_000;

// A spec with a describe, a test that passes and a test that fails, its error placed in the file
const FAILING_SPEC =
  "import { describe, expect, test } from 'bun:test';\n" +
  "describe('outer', () => {\n" +
  "  test('passes', () => { expect(1).toBe(1); });\n" +
  "  test('breaks here', () => { expect(1).toBe(2); });\n" +
  '});\n';

// A spec that fails to load, as it imports a file that is not there
const BROKEN_SPEC = "import { missing } from './nowhere.ts';\nmissing();\n";

// Makes a throwaway project of a package named `@bfloo/fixture` with the given spec files, runs the
// harness's script on it, and gives the path its progress file names as the JSON of the failures
async function failedRunsJson(specs: Record<string, string>): Promise<string> {
  // 1. The project, its package.json naming the package and each spec file in its place
  const folder = tempFolder();
  writeFileSync(join(folder, 'package.json'), '{ "name": "@bfloo/fixture", "private": true }\n');
  for (const [path, text] of Object.entries(specs)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }

  // 2. The real script run on it, as a package's test command does, with a progress file of its own
  // and one worker: Bun then prints each file's output in order, so the console block of the file
  // that fails to load sits under its own header. With several workers Bun may print it under
  // another file's, which `pairBlocks` (the harness's runner/lane-result.ts) rightly refuses to pair
  const progress = join(tempFolder(), 'progress.txt');
  const run = await runProcess(['bun', '--no-env-file', RUN_SCRIPT], {
    cwd: folder,
    env: { [PROGRESS_VARIABLE]: progress, BFLOO_TEST_WORKERS: '1' },
    timeout: 30_000
  });

  // 3. The line of the progress file that says where the JSON is
  const line = readFileSync(progress, 'utf8')
    .split('\n')
    .find((each) => each.startsWith(`@bfloo/fixture\t${TEST_PROGRESS_FAILURES}\t`));

  // 4. The run failed, as the project's specs do
  expect(run.exitCode).toBe(1);

  return line?.split('\t')[2] ?? '';
}

describe('readFailuresFile', () => {
  test(
    'reads what the harness wrote for a failed test and a file that failed to load, as the run made them',
    async () => {
      const path = await failedRunsJson({
        'src/a.unit.spec.ts': FAILING_SPEC,
        'src/b.unit.spec.ts': BROKEN_SPEC
      });

      const found = readFailuresFile(path);

      expect(FAILURES_FILE_VERSION).toBe(1);
      expect('failures' in found && found.failures).toMatchObject({
        version: 1,
        package: { name: '@bfloo/fixture' },
        steps: [],
        lanes: [
          {
            name: 'Quick lane',
            exitCode: 1,
            failed: [
              {
                file: 'src/a.unit.spec.ts',
                line: 4,
                describes: ['outer'],
                name: 'breaks here',
                type: 'AssertionError',
                message: expect.stringContaining('toBe'),
                place: { file: 'src/a.unit.spec.ts', line: 4, column: 41 }
              }
            ],
            loadFailures: [{ file: 'src/b.unit.spec.ts', text: expect.stringContaining('nowhere') }]
          }
        ]
      });
    },
    SLOW
  );

  test('says a file that is not there could not be read, and why', () => {
    const found = readFailuresFile(join(tempFolder(), 'missing.json'));

    expect('problem' in found && found.problem).toMatch(/^could not be read: .*ENOENT/);
  });

  test('says a file that cannot be opened could not be read', () => {
    const path = join(tempFolder(), 'locked.json');
    writeFileSync(path, '{}');
    chmodSync(path, 0o000);

    const found = readFailuresFile(path);

    // A user that may read it anyway (root) reads the empty object and refuses it
    expect('problem' in found).toBe(true);
  });

  test('refuses a file that is no JSON', () => {
    const path = join(tempFolder(), 'failures.json');
    writeFileSync(path, '{"version": 1,');

    const found = readFailuresFile(path);

    expect('problem' in found && found.problem).toMatch(/^is not JSON: /);
  });
});
