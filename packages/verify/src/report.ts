// The words verify prints, as text without colour: a check's line, the verdict, and what `--quiet`
// prints; and the run's other decisions that are plain values (why a check is not run, the exit
// code). main.ts paints them and decides where they go

import { count } from './count.ts';

/** How a verify run ended, for its verdict. */
export interface RunEnd {
  /** How many checks there are in all. */
  all: number;
  /** How many of them the run was asked to run. */
  ran: number;
  /** The labels of the checks that failed, in the order they ran. */
  failed: readonly string[];
  /** How long the run took, in words (`2m 37s`). */
  took: string;
}

// The width a check's detail is padded to in a line, so the times start in line
const DETAIL_WIDTH = 28;

// How wide the rule under a failed check's heading is, the label's width included
const HEADING_WIDTH = 60;

// What begins a failed check's heading
const HEADING_PREFIX = '── ';

/**
 * The heading above a failed check's report: its label on a rule.
 *
 * @param label - The check's label.
 * @returns The heading, without colour.
 */
export function failureHeading(label: string): string {
  return `${HEADING_PREFIX}${label} ${'─'.repeat(Math.max(0, HEADING_WIDTH - label.length))}`;
}

/**
 * A check's line on the checklist, as a log shows it: its mark, its label padded to the longest,
 * its detail padded, and its time.
 *
 * @param mark - The check's mark, painted if the caller likes.
 * @param label - The check's label.
 * @param width - The width of the longest label, which every label is padded to.
 * @param detail - A few words on how it ended; none: an empty column.
 * @param time - How long it took, in words.
 * @returns The line.
 */
export function checkLine(
  mark: string,
  label: string,
  width: number,
  detail: string | undefined,
  time: string
): string {
  return `  ${mark} ${label.padEnd(width)}  ${(detail ?? '').padEnd(DETAIL_WIDTH)} ${time}`;
}

/**
 * The text of a check on the live checklist, after its mark: its label padded to the longest, then
 * its detail.
 *
 * @param label - The check's label.
 * @param width - The width of the longest label.
 * @param detail - The words so far or at the end; none: only the label.
 * @returns The text.
 */
export function checkText(label: string, width: number, detail: string | undefined): string {
  return `${label.padEnd(width)}  ${detail ?? ''}`.trimEnd();
}

/**
 * The verdict, without its mark: `All 6 checks passed in 2m 37s`, `3 of 6 checks passed in 2.1s`
 * when only some were asked for, `1 of 6 checks failed in 2m 37s: Tests`.
 *
 * @param end - How the run ended.
 * @returns The sentence, one line.
 */
export function verdict({ all, ran, failed, took }: RunEnd): string {
  // 1. Passed: every check, or those asked for out of all
  if (failed.length === 0) {
    return ran === all
      ? `All ${count(all, 'check')} passed in ${took}`
      : `${ran} of ${count(all, 'check')} passed in ${took}`;
  }

  // 2. Failed: how many of those that ran, and which
  return `${failed.length} of ${count(ran, 'check')} failed in ${took}: ${failed.join(', ')}`;
}

/**
 * What `--quiet` prints last, without its mark: `verify passed: 6 checks in 2m 37s`, or
 * `verify failed: 1 of 6 checks in 2m 37s`.
 *
 * @param end - How the run ended.
 * @returns The sentence, one line.
 */
export function quietVerdict({ all, ran, failed, took }: RunEnd): string {
  // 1. The checks the verdict counts: all of them, or those that ran out of all
  const checks = ran === all ? count(all, 'check') : `${ran} of ${count(all, 'check')}`;

  // 2. Passed, or how many failed of those that ran
  return failed.length === 0
    ? `verify passed: ${checks} in ${took}`
    : `verify failed: ${failed.length} of ${count(ran, 'check')} in ${took}`;
}

/**
 * The summary a verbose run ends with, without its mark. A bare run keeps the words it always had
 * (`All checks passed in 3.1s`, `2 checks failed in 3.1s`); a subset says how many of the checks
 * it was (`All 3 of 6 checks passed in 3.1s`).
 *
 * @param end - How the run ended, its time in tenths of a second.
 * @returns The sentence, one line.
 */
export function verboseVerdict({ all, ran, failed, took }: RunEnd): string {
  // 1. A subset names how many checks it was, a bare run does not
  const subset = ran < all;

  // 2. Passed, or how many failed
  if (failed.length === 0) {
    return subset
      ? `All ${ran} of ${count(all, 'check')} passed in ${took}`
      : `All checks passed in ${took}`;
  }
  return subset
    ? `${failed.length} of ${count(ran, 'check')} failed in ${took}`
    : `${count(failed.length, 'check')} failed in ${took}`;
}

// The label of the Bun version check, whose failure stops the other checks from running
const BUN_VERSION_LABEL = 'Bun version';

/**
 * Why a check is not run: a different Bun can fail every other check for reasons that aren't theirs.
 *
 * @param index - Where the check is in the run, from 0.
 * @param firstFailed - The label of the first check that failed, if one did.
 * @returns The words for its line, or none when it runs.
 */
export function notRunReason(index: number, firstFailed: string | undefined): string | undefined {
  return index > 0 && firstFailed === BUN_VERSION_LABEL ? 'not run: the wrong Bun' : undefined;
}

/**
 * The exit code of a run.
 *
 * @param stopped - The signal that stopped it, if one did.
 * @param passed - Whether every check that ran passed.
 * @returns 130 when stopped with Ctrl+C, 143 when stopped with SIGTERM, 0 when it passed, else 1.
 */
export function exitCode(stopped: 'SIGINT' | 'SIGTERM' | undefined, passed: boolean): number {
  return stopped === 'SIGINT' ? 130 : stopped === 'SIGTERM' ? 143 : passed ? 0 : 1;
}

/**
 * What `--quiet` prints for a failed check: its label and detail, then its output indented.
 *
 * @param mark - The failure's mark, painted if the caller likes.
 * @param label - The check's label.
 * @param detail - A few words on why, or none.
 * @param output - What it printed, trimmed.
 * @returns The lines, joined by newlines.
 */
export function quietFailure(
  mark: string,
  label: string,
  detail: string | undefined,
  output: string
): string {
  const head = `${mark} ${label}: ${detail === undefined || detail === '' ? 'failed' : detail}`;
  return output === '' ? head : `${head}\n${output.replace(/^/gm, '  ')}`;
}

/**
 * The line that says where the whole output of the failed tests is (as of 2026-11-23).
 *
 * @param path - The log's path, which the test script wrote.
 * @returns The line, `Failed tests' full output: <path>`.
 */
export function failureLogLine(path: string): string {
  return `Failed tests' full output: ${path}`;
}

/**
 * Puts a line for each failed run's log at the end of a failed check's report, set apart by a
 * blank line, so trimming the output never cuts them off.
 *
 * @param output - The report, trimmed.
 * @param logs - The logs' paths; none leaves the report as it is.
 * @returns The report with its lines.
 */
export function withFailureLogs(output: string, logs: readonly string[]): string {
  // 1. Nothing to point at
  if (logs.length === 0) {
    return output;
  }

  // 2. A line for each log, under the output when there is some
  const lines = logs.map(failureLogLine).join('\n');
  return output === '' ? lines : `${output}\n\n${lines}`;
}

/**
 * What a failed check shows of the failed runs' logs: in CI, unless the call is quiet, each log
 * that can be read as a group to print after the failures (its title says where the log is), and
 * for every other log, the line naming it at the end of the report.
 *
 * @param shown - The failed check's report.
 * @param logs - The logs' paths.
 * @param call - Whether this runs in CI (`ci`), whether the output is to be kept to the verdict
 * and the failures (`quiet`), and the token made for this run that fences a log's content
 * (`token`, see {@link failureLogGroups}).
 * @param read - Reads a log's text, or says `undefined` when it can't.
 * @returns The report with the lines of {@link withFailureLogs} for the logs that got no group, and
 * the groups of {@link failureLogGroups} to print: none unless `ci` and not `quiet`.
 */
export function failureLogReport(
  shown: string,
  logs: readonly string[],
  call: { ci: boolean; quiet: boolean; token: string },
  read: (path: string) => string | undefined
): { output: string; groups: string[] } {
  // 1. The logs that get a group: those read, in CI, unless quiet
  const grouped = new Set<string>();
  const groups: string[] = [];
  if (call.ci && !call.quiet) {
    for (const path of logs) {
      const [group] = failureLogGroups([path], read, call.token);
      if (group !== undefined) {
        grouped.add(path);
        groups.push(group);
      }
    }
  }

  // 2. A line for each log without one
  return {
    output: withFailureLogs(
      shown,
      logs.filter((path) => !grouped.has(path))
    ),
    groups
  };
}

/**
 * Each failed run's log as a collapsed group of GitHub Actions' log, so a CI job's log holds the
 * whole output without filling the page. The content sits between `::stop-commands::<token>` and
 * `::<token>::`, so that nothing the log says (an `::endgroup::` of Bun's, an `::error` line) is a
 * command to GitHub: only the token resumes them. A log that can't be read, or that holds the
 * token, gets no group.
 *
 * @param logs - The logs' paths.
 * @param read - Reads a log's text, or says `undefined` when it can't.
 * @param token - A word made fresh for the run that no log holds, which fences each content.
 * @returns A block for each log that was read, from `::group::` to `::endgroup::`, the group's
 * title the same line {@link failureLogLine} says.
 */
export function failureLogGroups(
  logs: readonly string[],
  read: (path: string) => string | undefined,
  token: string
): string[] {
  return logs.flatMap((path) => {
    const content = read(path);
    // A log that holds the token could close its own fence, so it gets no group
    return content === undefined || content.includes(token)
      ? []
      : [
          `::group::${failureLogLine(path)}\n::stop-commands::${token}\n${content.trimEnd()}\n::${token}::\n::endgroup::`
        ];
  });
}
