// Test only: a temporary folder for one test, removed when the test ends

// Packages
import { onTestFinished } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Project
import { requireHarness } from './harness-env.ts';
import { requireTest } from './test-state.ts';

// Every folder made in this spec file, so one whose removal was skipped (Bun skips the test's
// onTestFinished callbacks when an afterEach throws) is still removed: before the next test, or
// when the file's run ends
const made: string[] = [];

// Gives the owner every right on a folder and everything under it, so a test that made part of it
// read-only can't stop its removal
function makeRemovable(folder: string): void {
  chmodSync(folder, 0o700);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      makeRemovable(join(folder, entry.name));
    }
  }
}

function remove(folder: string): void {
  if (!existsSync(folder)) {
    return;
  }
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    makeRemovable(folder);
    rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
}

/**
 * Removes every folder made in this spec file that is still there, for the setup to call before
 * each test.
 */
export function removeFolders(): void {
  for (const folder of made.splice(0)) {
    remove(folder);
  }
}

process.on('exit', removeFolders);

/**
 * Makes an empty folder under the system's temporary folder, for the test that is running, and
 * removes it, with everything in it, when the test ends, passed or failed, read-only parts
 * included. Called in the test itself or in a `beforeEach`.
 *
 * The folder is removed after the test's own `afterEach`, by a callback registered when it is
 * made: Bun runs a test's `onTestFinished` callbacks in the order they were registered, so one the
 * test registers later (to stop a process still using the folder, say) runs after the folder is
 * gone. Stop such a process in an `afterEach`.
 *
 * The path is the folder's real path, links resolved, so it compares equal to the paths the code
 * under test reads back (on macOS the temporary folder is under `/var`, a link to `/private/var`).
 *
 * @returns The folder's real path.
 * @throws {Error} When no test is running, as in a `beforeAll`, or when the run bypassed the test
 * script.
 */
export function tempFolder(): string {
  requireHarness('tempFolder');
  requireTest('tempFolder', 'a folder');
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'bfloo-test-')));
  made.push(folder);
  onTestFinished(() => {
    remove(folder);
  });
  return folder;
}
