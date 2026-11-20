// The replay of a team's migrations: its migrate command run on one empty throwaway database in a
// checkout of the base commit and then of the head commit, a snapshot read after each, so the
// second run applies only what the pull request added

import { placeOf } from '@bfloo/database/connection/settings';
import { asCommand, say, type Words } from '@bfloo/words';

import type { CheckoutProblem } from '../lib/worktree.ts';
import { withCheckouts } from '../lib/worktree.ts';
import { readSnapshot } from '../snapshot/read.ts';
import { commandEnvironment, secretsOf } from './environment.ts';
import { runStep, type StepContext } from './step.ts';
import type { Replayed, ReplayedCommit, ReplayInput, Side } from './types.ts';

// Why checkouts couldn't be made, in a person's words
function checkoutWords(problem: CheckoutProblem): Words {
  switch (problem.kind) {
    case 'no_git':
      return say`The replay needs git, and there is no ${asCommand('git')} on the PATH.`;
    case 'missing':
      return say`'${problem.ref}' names no commit in this repository. A shallow clone lacks the history before its newest commit: in CI, fetch the full history (${asCommand('actions/checkout')} with fetch-depth: 0).`;
    case 'failed':
      return say`git couldn't check out the commits: ${problem.message}`;
  }
}

// The migrations run at one commit, in its checkout: the install command if there is one, then the
// migrate command, then a snapshot of the database
async function replayAt(
  at: Side,
  ref: string,
  folder: string,
  input: ReplayInput,
  context: StepContext
): Promise<ReplayedCommit | { problem: Words }> {
  // 1. The caller told this run begins, and the install command, when the team has one
  input.onStart?.(at);
  if (input.install !== undefined) {
    const installed = await runStep('install', at, ref, input.install, folder, context);
    if ('problem' in installed) {
      return installed;
    }
  }

  // 2. The migrate command, on the database as the earlier run left it
  const migrated = await runStep('migrate', at, ref, input.command, folder, context);
  if ('problem' in migrated) {
    return migrated;
  }

  // 3. The database's structure after it
  const read = await readSnapshot(input.settings);
  return 'problem' in read ? read : { snapshot: read.snapshot, ...migrated };
}

/**
 * Replays a team's migrations on one throwaway database: the migrate command (after the install
 * command, if any) run in a checkout of the base commit and a snapshot read, then the same in a
 * checkout of the head commit against the same database, so only the pull request's new
 * migrations run and `diffSnapshots(before, after, { sameDatabase: true })` tells what they did.
 * The database must hold no tables (a schema, a type, a view or a function it holds besides is not
 * looked for). The checkouts are git worktrees in a temporary folder, removed whatever happens,
 * an interrupt through `input.signal` included. The commands get the address in `urlVariable` and
 * the extra variables, and none of the person's libpq variables; the address and the password are
 * blanked out of the output, and appear in no word of bfloo's.
 *
 * @param input - What to replay and where ({@link ReplayInput}); `onStart` is told as each
 * commit's run begins.
 * @returns The run at each commit; or why the replay stopped, in a person's words: the database
 * holds a table or can't be read, a ref names no commit, or a command failed, timed out, was
 * interrupted or was ended by a signal, with the last lines of its output.
 * @throws {unknown} What starting git or a command throws besides their absence or failure, such
 * as a shell that can't be started: a bug. Also an Error when a checkout was not made for each
 * commit: a bug.
 */
export async function replayMigrations(input: ReplayInput): Promise<Replayed | { problem: Words }> {
  // 1. The database as it is: without tables, or the replay would run the migrations on someone's
  // data
  const first = await readSnapshot(input.settings);
  if ('problem' in first) {
    return first;
  }
  const held = first.snapshot.tables.length + first.snapshot.leftOut.length;
  if (held > 0) {
    return {
      problem: say`The replay runs your migrations on its database, so the database must be empty: '${input.settings.database}' on ${placeOf(input.settings)} holds ${held === 1 ? 'a table' : `${held} tables`}.`
    };
  }

  // 2. What every command runs with
  const context: StepContext = {
    env: commandEnvironment(input),
    secrets: secretsOf(input),
    timeLimit: input.timeLimit,
    ...(input.signal === undefined ? {} : { signal: input.signal })
  };

  // 3. The base and the head checked out, and the base's migrations run, then the head's
  const checked = await withCheckouts(
    input.repo,
    [input.base, input.head],
    input.shell,
    async ([baseFolder, headFolder]) => {
      // One checkout for each ref asked for: a bug otherwise
      if (baseFolder === undefined || headFolder === undefined) {
        throw new Error('A checkout was not made for each commit.');
      }
      const before = await replayAt('base', input.base, baseFolder, input, context);
      if ('problem' in before) {
        return before;
      }
      const after = await replayAt('head', input.head, headFolder, input, context);
      return 'problem' in after ? after : { before, after };
    }
  );

  // 4. The checkouts' problem, or what the work gave
  return 'problem' in checked ? { problem: checkoutWords(checked.problem) } : checked.result;
}
