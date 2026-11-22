// The checklist `bfloo review` and `bfloo gate` show on stderr while they work: each step that
// finishes stays as a line with its mark and its time, and the step running shows its time ticking
// at the right edge (as of 2026-11-21), on a terminal only. Whether it shows is the terminal
// layer's call (`progress`): nothing in a pipe, in CI or with `--json`

import type { Context, Format } from '../program/types.ts';

/** The checklist of a run: the context's progress, which a spec leaves out. */
export type Checklist = ReturnType<NonNullable<Context['progress']>>;

/** The words of one step: while it runs, once it is done, and when it failed. */
export interface StepWords {
  /** While it runs, ending in `…`: `Checking production…`. */
  running: string;
  /** Once it is done, as a line of the list: `Checked production`. */
  done: string;
  /** When it failed, as a line of the list: `Could not check production`. */
  failed: string;
}

/**
 * Starts the checklist of a run, for a person to watch: transient and kept as a checklist, so the
 * report takes its place under the finished steps. None for `--json`, whose output is for a
 * program, and none where the context gives no progress, as a spec leaves it.
 *
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param progress - The context's way to start a progress.
 * @returns The checklist, or `undefined`: nothing is shown. The command finishes it.
 */
export function checklistOf(format: Format, progress: Context['progress']): Checklist | undefined {
  return format === 'text' ? progress?.({ transient: true, checklist: true }) : undefined;
}

/**
 * Runs one step of the checklist: its line while it runs, ended as done, or as failed when what it
 * gives is a problem.
 *
 * @typeParam Result - What the work gives: an object, which holds `problem` when it failed.
 * @param shown - The checklist; none shows nothing, and the work still runs.
 * @param words - The step's words.
 * @param work - What the step does, giving a value or a `{ problem }`.
 * @returns What the work gave.
 */
export async function stepped<Result extends object>(
  shown: Checklist | undefined,
  words: StepWords,
  work: () => Promise<Result>
): Promise<Result> {
  // 1. The step's line, and the work
  const task = shown?.task(words.running);
  const result = await work();

  // 2. The line ended as the work went
  if ('problem' in result) {
    task?.fail(words.failed);
  } else {
    task?.succeed(words.done);
  }
  return result;
}
