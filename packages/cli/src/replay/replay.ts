// The replay of a team's migrations: its migrate command run on one empty throwaway database in a
// checkout of the commit it starts from and then of the head commit, a snapshot read after each,
// so the second run applies only what the pull request added

import { placeOf } from '@bfloo/database/connection/settings';

import type { CheckoutProblem } from '../lib/worktree.ts';
import { sweepCheckouts, withCheckouts } from '../lib/worktree.ts';
import { BFLOO_NAMESPACE } from '../snapshot/constants.ts';
import { byBytes } from '../snapshot/order.ts';
import { readSnapshot } from '../snapshot/read.ts';
import type { LeftOutPlace, Snapshot } from '../snapshot/types.ts';
import { commandEnvironment, secretsOf } from './environment.ts';
import { latestEndOf } from './latest-end.ts';
import { runStep, type StepContext } from './step.ts';
import type {
  Existing,
  Replayed,
  ReplayedCommit,
  ReplayInput,
  ReplayProblem,
  Side
} from './types.ts';

// The schemas every snapshot of a replay reads: the ones compared, and bfloo's own namespace
// beside them, so bfloo's tables are listed as left out
function readSchemasOf(input: ReplayInput): string[] {
  return [...input.schemas, BFLOO_NAMESPACE];
}

// Every table a snapshot holds in the schemas compared, the ones it leaves out too (a migration
// tool's and an extension's), ordered by schema and then name. Bfloo's own namespace is never one
// of the schemas compared, so its tables are not counted
function tablesIn(snapshot: Snapshot, compared: readonly string[]): LeftOutPlace[] {
  const held = [...snapshot.tables, ...snapshot.leftOut].map(({ namespace, name }) => ({
    namespace,
    name
  }));
  return held
    .filter(({ namespace }) => compared.includes(namespace))
    .sort((a, b) => byBytes(a.namespace, b.namespace) || byBytes(a.name, b.name));
}

// Why checkouts couldn't be made, as data
function checkoutProblem(problem: CheckoutProblem): ReplayProblem {
  switch (problem.kind) {
    case 'no_git':
      return { found: 'no_git' };
    case 'missing':
      return { found: 'missing', ref: problem.ref };
    case 'failed':
      return { found: 'checkout_failed', message: problem.message };
  }
}

// The problem of a replay the caller's `stop` ended
const STOPPED: { problem: ReplayProblem } = { problem: { found: 'stopped' } };

// Whether the caller has asked the replay to stop (`ReplayInput.stop`)
function stopped(input: ReplayInput): boolean {
  return input.stop?.() === true;
}

// The migrations run at one commit, in its checkout: the install command if there is one, then the
// migrate command, then a snapshot of the database
async function replayAt(
  at: Side,
  ref: string,
  folder: string,
  input: ReplayInput,
  context: StepContext
): Promise<ReplayedCommit | { problem: ReplayProblem }> {
  // 1. The caller told this run begins, and the install command, when the team has one, unless
  // the caller has stopped the replay
  input.onStart?.(at);
  if (stopped(input)) {
    return STOPPED;
  }
  if (input.install !== undefined) {
    const installed = await runStep('install', at, ref, input.install, folder, context);
    if ('problem' in installed) {
      return installed;
    }
    if (stopped(input)) {
      return STOPPED;
    }
  }

  // 2. The migrate command, on the database as the earlier run left it
  const migrated = await runStep('migrate', at, ref, input.command, folder, context);
  if ('problem' in migrated) {
    return migrated;
  }

  // 3. The database's structure after it, unless the replay was stopped while the command ran:
  // its result is not used
  if (stopped(input)) {
    return STOPPED;
  }
  const read = await readSnapshot(
    input.settings,
    readSchemasOf(input),
    at === 'base' && input.display === true ? { display: true } : {}
  );
  return 'problem' in read
    ? { problem: { found: 'unreadable', why: read.problem.what } }
    : { snapshot: read.snapshot, ...migrated };
}

/**
 * Replays a team's migrations on one throwaway database: the migrate command (after the install
 * command, if any) run in a checkout of the commit it starts from and a snapshot read, then the
 * same in a checkout of the head commit against the same database, so only the pull request's new
 * migrations run and `diffSnapshots(before, after, { sameDatabase: true })` tells what they did.
 * The database must hold no tables in the schemas compared (`input.schemas`): a table of a
 * migration tool or an extension counts, and so does a partition; a table in another schema, a
 * type, a view or a function it holds besides is not looked for (as of 2026-11-28). The schemas
 * and the enum types it held before anything ran are kept in `existed` (the first read, which
 * checks this, as of 2026-12-03), so a judgment tells what the migrations made from what a
 * database given had already. The checkouts are git worktrees in a temporary folder, removed
 * whatever happens, an interrupt through `input.signal` included; those of an earlier run that was
 * killed, which could remove nothing, are swept first (`sweepCheckouts`, as of 2026-11-23). The team's commands start from
 * `input.environment` less its libpq variables, and get the extra variables and the address in
 * `urlVariable`; git, which checks the commits out, runs with `input.shell`, never with what the
 * commands are given (as of 2026-11-23). The address and the password are blanked out of the
 * output, and appear in no word of bfloo's.
 *
 * @param input - What to replay and where ({@link ReplayInput}); `onStart` is told as each
 * commit's run begins, and `stop` is asked at each step's edge (as of 2026-11-28).
 * @returns What the database held before, and the run at each commit; or why the replay stopped,
 * as data ({@link ReplayProblem}): the database holds a table in the schemas compared or can't be
 * read, a ref names no commit, or a command failed, timed out, was interrupted or was ended by a
 * signal, with the end of its output, or the caller's `stop` ended it (`stopped`).
 * @throws {unknown} What starting git or a command throws besides their absence or failure, such
 * as a shell that can't be started: a bug. Also an Error when a checkout was not made for each
 * commit: a bug.
 */
export async function replayMigrations(
  input: ReplayInput
): Promise<Replayed | { problem: ReplayProblem }> {
  // 1. The checkouts a run that was killed left behind swept, before anything else
  // (`sweepCheckouts` says nothing of a sweep it can't make)
  sweepCheckouts(input.repo, input.shell);

  // 2. The database as it is: without tables in the schemas compared, or the replay would run the
  // migrations on someone's data. A table in another schema (a platform's, such as Supabase's
  // `auth`) is not looked for. Not read when the caller has stopped the replay already
  if (stopped(input)) {
    return STOPPED;
  }
  const first = await readSnapshot(input.settings, readSchemasOf(input));
  if ('problem' in first) {
    return { problem: { found: 'unreadable', why: first.problem.what } };
  }
  const held = tablesIn(first.snapshot, input.schemas);
  if (held.length > 0) {
    return {
      problem: {
        found: 'not_empty',
        database: input.settings.database,
        place: placeOf(input.settings),
        tables: held
      }
    };
  }

  // 3. What the database held before anything ran, kept from this read, so what the migrations
  // made can be told from what a database given had already
  const existed: Existing = {
    schemas: first.snapshot.schemas,
    enums: first.snapshot.enums.map(({ namespace, name }) => ({ namespace, name }))
  };

  // 4. What every command runs with
  const context: StepContext = {
    env: commandEnvironment(input),
    secrets: secretsOf(input),
    timeLimit: input.timeLimit,
    ...(input.signal === undefined ? {} : { signal: input.signal })
  };

  // 5. The base and the head checked out, and the base's migrations run, then the head's
  const checked = await withCheckouts(
    input.repo,
    [input.base, input.head],
    input.shell,
    latestEndOf(input.timeLimit),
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
      return 'problem' in after ? after : { existed, before, after };
    }
  );

  // 6. The checkouts' problem, or what the work gave
  return 'problem' in checked ? { problem: checkoutProblem(checked.problem) } : checked.result;
}
