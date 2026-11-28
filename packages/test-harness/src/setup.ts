// Test only: the setup every spec file gets, loaded by the test script (run.ts) with --preload.
// Under --isolate, and under --parallel, it runs again for each file, so each file gets its own
// copy of these hooks. When `verify` runs the tests it also asks (PROGRESS_VARIABLE) for a line in a
// file as each test ends and as each spec file ends, written through progress-notes.ts

import { afterAll, afterEach, beforeEach, expect, jest, mock, setSystemTime } from 'bun:test';

import { PROGRESS_FILE, PROGRESS_TEST } from './harness-env.ts';
import { packageName } from './package-name.ts';
import { noteProgress, progressAsked } from './progress-notes.ts';
import { removeFolders } from './temp-folder.ts';
import { beginTest, endTest } from './test-state.ts';

// The start of every line noted, the name of the package the run is in. It is read now, as a test
// may change the working folder, and only when `verify` asked: otherwise nothing is read
const progressName = progressAsked() ? packageName(process.cwd()) : undefined;

// Notes in the progress file, when `verify` asked, that a test or a spec file ended: one short
// append (`noteProgress`), so the lines of spec files running in other processes never mix
function noteEnd(what: typeof PROGRESS_TEST | typeof PROGRESS_FILE): void {
  if (progressName !== undefined) {
    noteProgress(progressName, what);
  }
}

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
  // 4. The test's end noted for `verify`, when it asked
  noteEnd(PROGRESS_TEST);
});

// After the last test of a spec file: the file's end noted for `verify`, when it asked, so it can
// count the files done against the number the test script announced
afterAll(() => {
  noteEnd(PROGRESS_FILE);
});
