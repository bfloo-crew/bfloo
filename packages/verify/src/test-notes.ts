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
 * The variable holding the file where the test script and its setup add lines, each the package's
 * name, a tab and what happened, so verify can show how far the run has come. The harness reads
 * the same name (`PROGRESS_VARIABLE` in packages/test-harness/src/harness-env.ts).
 */
export const TEST_PROGRESS_VARIABLE = 'BFLOO_TEST_PROGRESS';

/**
 * The variable that makes the test script count its spec files and exit 0, running nothing, which
 * verify sets for a run in CI before the real one (`COUNT_ONLY_VARIABLE` in the harness's
 * harness-env.ts, which a spec holds equal).
 */
export const TEST_COUNT_ONLY_VARIABLE = 'BFLOO_TEST_COUNT_ONLY';

/**
 * What a progress line says when a test ended (`PROGRESS_TEST` in the harness's harness-env.ts,
 * which a spec holds equal).
 */
export const TEST_PROGRESS_TEST = 'test';

/**
 * What a progress line says when a spec file ended (`PROGRESS_FILE` in the harness's
 * harness-env.ts, which a spec holds equal).
 */
export const TEST_PROGRESS_FILE = 'file';

/**
 * What a progress line says, before a number, when a run starts and will run that many spec files
 * (`PROGRESS_FILES` in the harness's harness-env.ts, which a spec holds equal).
 */
export const TEST_PROGRESS_FILES = 'files';

/**
 * What a progress line says, before a path, when a failed run wrote its log
 * (`PROGRESS_FAILURE_LOG` in the harness's harness-env.ts, which a spec holds equal). The harness
 * also writes a `failures` line, with the path of the JSON of the run's failures
 * (`PROGRESS_FAILURES`); verify does not read that word yet, its reader of the JSON being the next
 * commit's (as of 2026-11-28).
 */
export const TEST_PROGRESS_FAILURE_LOG = 'failure-log';

/**
 * What a progress line says, before a number, after a lane's `bun test` ended (`PROGRESS_LANE` in
 * the harness's harness-env.ts, which a spec holds equal).
 */
export const TEST_PROGRESS_LANE = 'lane';

/**
 * The name of the quick lane, which starts the line the test script says as the lane starts
 * (`QUICK_LANE` in the harness's harness-env.ts, which a spec holds equal).
 */
export const TEST_QUICK_LANE = 'Quick lane';

/**
 * The name of the container lane, likewise (`CONTAINER_LANE` in the harness's harness-env.ts, which
 * a spec holds equal).
 */
export const TEST_CONTAINER_LANE = 'Container lane';

/**
 * Puts what the test script noted on a check's line in the checklist, passed or not, after its few
 * words: a skip must not pass unseen.
 *
 * @typeParam T - The check's outcome.
 * @param outcome - The check's outcome, with the few words of its line in `detail`.
 * @param notes - The lines noted, in order.
 * @returns The outcome, its `detail` its few words and the notes joined by `; ` when there are
 * notes, a control character of a note (a `\r` the runner would read as a line's start) shown as
 * a space.
 */
export function withNotes<T extends { detail?: string }>(outcome: T, notes: readonly string[]): T {
  // The words and the notes, whichever there are, each on one line
  // eslint-disable-next-line no-control-regex -- the control characters are what is replaced
  const oneLine = (note: string) => note.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  const parts = [outcome.detail ?? '', ...notes.map(oneLine)].filter((part) => part !== '');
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
