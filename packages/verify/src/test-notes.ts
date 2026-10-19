// What the test script notes about a run, such as the PostgreSQL suites it skipped without Docker,
// brought back to verify's Tests line through a file the run is given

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
 * Puts what the test script noted on a check's line in the checklist, passed or not, in place of
 * its few words: a skip must not pass unseen.
 *
 * @typeParam T - The check's outcome.
 * @param outcome - The check's outcome, with the few words of its line in `detail`.
 * @param notes - The lines noted, in order.
 * @returns The outcome, its `detail` the notes joined by `; ` when there are any.
 */
export function withNotes<T extends { detail?: string }>(outcome: T, notes: readonly string[]): T {
  return notes.length > 0 ? { ...outcome, detail: notes.join('; ') } : outcome;
}

/**
 * Gives a run of the tests a file to note things in, and reads back what was noted once it ends.
 *
 * @typeParam T - What `run` returns.
 * @param run - Runs the tests, given the environment to add for the test script.
 * @returns What `run` returned, and the lines noted, in order.
 */
export async function withTestNotes<T>(
  run: (env: Record<string, string>) => Promise<T>
): Promise<{ result: T; notes: string[] }> {
  // 1. A file of the run's own, in a fresh temporary folder
  const folder = mkdtempSync(join(tmpdir(), 'bfloo-verify-'));
  const file = join(folder, 'notes.txt');
  try {
    // 2. The run, told where to note things, then its notes, a line each; none if it wrote none
    const result = await run({ [TEST_NOTES_VARIABLE]: file });
    const notes = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    return { result, notes };
  } finally {
    // 3. The folder removed, whatever the run did
    rmSync(folder, { recursive: true, force: true });
  }
}
