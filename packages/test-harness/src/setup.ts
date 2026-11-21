// Test only: the setup every spec file gets, loaded by the test script (run.ts) with --preload.
// Under --isolate it runs again for each file, so each file gets its own copy of these hooks. When
// `verify` runs the tests it also asks (PROGRESS_VARIABLE) for a line in a file as each test ends

import { afterEach, beforeEach, expect, jest, mock, setSystemTime } from 'bun:test';
import { appendFileSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { PROGRESS_VARIABLE } from './harness-env.ts';
import { removeFolders } from './temp-folder.ts';
import { beginTest, endTest } from './test-state.ts';

// Where each test's end is noted for `verify`, when it asked: the file, or none
const progressFile = process.env[PROGRESS_VARIABLE];

// The package the run is in, by the name its package.json gives (its folder's name where there is
// none to read), read now, as a test may change the working folder
function packageName(): string {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
    if (typeof manifest === 'object' && manifest !== null && 'name' in manifest) {
      return typeof manifest.name === 'string' ? manifest.name : basename(process.cwd());
    }
  } catch {
    // No readable package.json: the folder's name stands
  }
  return basename(process.cwd());
}

// The line noted for each test: the name of the package the run is in
const progressLine = `${packageName()}\n`;

// Before each test: an assertion required, the last test's leftovers gone, the test marked running
beforeEach(() => {
  // 1. A test that runs no `expect` fails: it can't pass by asserting nothing
  expect.hasAssertions();
  // 2. A folder whose removal was skipped goes before the next test
  removeFolders();
  // 3. The test marked as running, for the helpers that make something for it
  beginTest();
});

// After each test: the test marked ended, and everything it faked put back
afterEach(() => {
  // 1. No test running, until the next begins
  endTest();
  // 2. Spies go back to the real methods, and every double's calls are cleared. A `mock(impl)`
  // keeps its `impl`: in Bun, resetting a double would drop it
  mock.restore();
  mock.clearAllMocks();
  // 3. The real timers and the real date, whatever the test faked
  jest.useRealTimers();
  setSystemTime();
  // 4. The test's end noted for `verify`, when it asked: one short append, so the lines of spec
  // files running in other processes never mix
  if (progressFile !== undefined) {
    appendFileSync(progressFile, progressLine);
  }
});
