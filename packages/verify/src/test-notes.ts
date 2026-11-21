// What the test script notes about a run, such as the PostgreSQL suites it skipped without Docker,
// brought back to verify's Tests line through a file the run is given, and a second file it adds a
// line to as each test ends, which verify reads while the run goes on (test-progress.ts)

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The variable holding the file where the test script, `bfloo-test`, adds a line about the run,
 * such as the PostgreSQL suites it skipped without Docker. The harness reads the same name
 * (`NOTES_VARIABLE` in packages/test-harness/src/harness-env.ts); verify can't import it, as code
 * outside the tests never imports the harness.
 */
export const TEST_NOTES_VARIABLE = 'BFLOO_TEST_NOTES';

/**
 * The variable holding the file where the test script's setup adds a line as each test ends, the
 * package's folder name, so verify can show how far the run has come. The harness reads the same
 * name (`PROGRESS_VARIABLE` in packages/test-harness/src/harness-env.ts).
 */
export const TEST_PROGRESS_VARIABLE = 'BFLOO_TEST_PROGRESS';

/**
 * Puts what the test script noted on a check's line in the checklist, passed or not, after its few
 * words: a skip must not pass unseen.
 *
 * @typeParam T - The check's outcome.
 * @param outcome - The check's outcome, with the few words of its line in `detail`.
 * @param notes - The lines noted, in order.
 * @returns The outcome, its `detail` its few words and the notes joined by `; ` when there are
 * notes.
 */
export function withNotes<T extends { detail?: string }>(outcome: T, notes: readonly string[]): T {
  // The words and the notes, whichever there are
  const parts = [outcome.detail ?? '', ...notes].filter((part) => part !== '');
  return notes.length > 0 ? { ...outcome, detail: parts.join('; ') } : outcome;
}

/**
 * Gives a run of the tests a file to note things in and one to note each test's end in, and reads
 * back what was noted once it ends.
 *
 * @typeParam T - What `run` returns.
 * @param run - Runs the tests, given the environment to add for the test script.
 * @returns What `run` returned, and the lines noted, in order.
 */
export async function withTestNotes<T>(
  run: (env: Record<string, string>) => Promise<T>
): Promise<{ result: T; notes: string[] }> {
  // 1. Files of the run's own, in a fresh temporary folder
  const folder = mkdtempSync(join(tmpdir(), 'bfloo-verify-'));
  const file = join(folder, 'notes.txt');
  try {
    // 2. The run, told where to note things, then its notes, a line each; none if it wrote none
    const result = await run({
      [TEST_NOTES_VARIABLE]: file,
      [TEST_PROGRESS_VARIABLE]: join(folder, 'progress.txt')
    });
    const notes = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    return { result, notes };
  } finally {
    // 3. The folder removed, whatever the run did
    rmSync(folder, { recursive: true, force: true });
  }
}
