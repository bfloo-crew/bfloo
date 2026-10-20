// Test only: the setup every spec file gets, loaded by the test script (run.ts) with --preload.
// Under --isolate it runs again for each file, so each file gets its own copy of these hooks

import { afterEach, beforeEach, expect, jest, mock, setSystemTime } from 'bun:test';

import { removeFolders } from './temp-folder.ts';
import { beginTest, endTest } from './test-state.ts';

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
});
