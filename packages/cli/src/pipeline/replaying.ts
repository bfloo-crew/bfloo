// The replay as `bfloo review` and `bfloo gate` run it: the migrations replayed on the throwaway
// database, with a spinner for a person while they run

import type { Words } from '../lib/utils/words.ts';
import type { Context, Format } from '../program/types.ts';
import { replayMigrations } from '../replay/replay.ts';
import type { Replayed, ReplayInput } from '../replay/types.ts';

/**
 * Replays the team's migrations at a base and a head commit on the throwaway database, a spinner
 * on stderr while they run for a person (`text`); none for `--json`, whose output is for a program.
 * It ends when the replay does, and says so on a replay that stopped.
 *
 * @param input - What the replay is given (`replayMigrations`).
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @param progress - The context's way to start a spinner; left out, as in a spec: none.
 * @returns The database after each commit; or why the replay stopped.
 */
export async function replayShown(
  input: ReplayInput,
  format: Format,
  progress: Context['progress']
): Promise<Replayed | { problem: Words }> {
  // 1. The spinner, transient: the report takes its place
  const shown = format === 'text' ? progress?.({ transient: true }) : undefined;
  const task = shown?.task('Replaying the migrations…');

  // 2. The migrations replayed
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  const replayed = await replayMigrations(input);

  // 3. The spinner ended as the replay went, and a replay that stopped said
  if ('problem' in replayed) {
    task?.fail('The replay stopped');
  } else {
    task?.succeed('Replayed the migrations');
  }
  await shown?.finish();
  return replayed;
}
