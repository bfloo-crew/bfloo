// Test only: the setup every spec file gets, loaded by the test script (run.ts) with --preload.
// Under --isolate it runs again for each file, so each file gets its own copy of these hooks

// Packages
import { afterEach, beforeEach, expect, jest, mock, setSystemTime } from 'bun:test';

// Project
import { removeFolders } from './temp-folder.ts';
import { beginTest, endTest } from './test-state.ts';

beforeEach(() => {
  // A test that runs no `expect` fails: it can't pass by asserting nothing
  expect.hasAssertions();
  // A folder whose removal was skipped goes before the next test
  removeFolders();
  beginTest();
});

afterEach(() => {
  endTest();
  // Spies go back to the real methods, and every double's calls are cleared. A `mock(impl)` keeps
  // its `impl`: in Bun, resetting a double would drop it
  mock.restore();
  mock.clearAllMocks();
  // The real timers and the real date, whatever the test faked
  jest.useRealTimers();
  setSystemTime();
});
