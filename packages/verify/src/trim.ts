// What a failed check shows of its output when it is a tool's own (types, lint, formatting): its
// first lines, so the report stays small enough for a person, or an AI agent, to read at a glance.
// `bun run verify -v` always shows everything. The failed Tests check is no tool's output: its
// report is made from the harness's results and cut between failures (`failure-report.ts`,
// `failure-cut.ts`), and only the limit below is shared

/** The most lines a failed check's report holds, its last line saying what was left out. */
export const MAX_LINES = 150;

/**
 * Keeps the first lines of a failed check's output, the last line of what is shown saying how
 * many were left out.
 *
 * @param output - The output.
 * @param pointer - What the last line says to do for everything, such as the command that shows it.
 * @returns The output when it fits in {@link MAX_LINES}; otherwise its first lines and a last line
 * saying how many more there were.
 */
export function capLines(output: string, pointer: string): string {
  // 1. It fits
  const lines = output.split('\n');
  if (lines.length <= MAX_LINES) {
    return output;
  }

  // 2. The first lines, leaving the last of the cap for the line that says what was left out
  const kept = lines.slice(0, MAX_LINES - 1);
  return [...kept, `… ${lines.length - kept.length} more lines: ${pointer} shows everything`].join(
    '\n'
  );
}

/**
 * Trims a failed check's output as its report shows it: to {@link MAX_LINES}. In CI, where nothing
 * is kept but the job's log, nothing is cut: the whole output is shown.
 *
 * @param output - What the check printed, tidied.
 * @param pointer - The command that shows everything, for the last line when lines were cut.
 * @param inCi - Whether this is CI, where no check's output is cut to {@link MAX_LINES}.
 * @returns The output for the report.
 */
export function trimFailure(output: string, pointer: string, inCi = false): string {
  return inCi ? output : capLines(output, pointer);
}
