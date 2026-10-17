// Test only: the setup every spec file gets, loaded by the test script (run.ts) with --preload.
// Under --isolate it runs again for each file, so each file gets its own copy of these hooks

// Packages
import { afterEach, beforeEach, expect, jest, mock, setSystemTime } from 'bun:test';

// Project
import { beginTest, endTest } from './temp-folder.ts';

beforeEach(() => {
  // A test that runs no `expect` fails: it can't pass by asserting nothing
  expect.hasAssertions();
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
