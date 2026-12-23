// The replay of a team's migrations: its migrate command run on one empty throwaway database in a
// checkout of the commit it starts from and then of the head commit, a snapshot read after each,
// so the second run applies only what the pull request added

import { placeOf } from '@bfloo/database/connection/settings';
import type { Words } from '@bfloo/words';

import type { CheckoutProblem } from '../lib/worktree.ts';
import { sweepCheckouts, withCheckouts } from '../lib/worktree.ts';
import { BFLOO_NAMESPACE } from '../snapshot/constants.ts';
import { byBytes } from '../snapshot/order.ts';
import { readSnapshot } from '../snapshot/read.ts';
import type { LeftOutPlace, Snapshot } from '../snapshot/types.ts';
import { commandEnvironment, secretsOf } from './environment.ts';
import { failedAtStartWithExit } from './failed-at-start.ts';
import { latestEndOf } from './latest-end.ts';
import { runStep, type StepContext } from './step.ts';
import type {
  CommandProblem,
  EndedByExit,
  Existing,
  Replayed,
  ReplayedCommit,
  ReplayInput,
  ReplayProblem,
  Side
} from './types.ts';

// What a read of a database that could not be made says in a problem of the replay: its reason and,
// when the connection has one, what to do about it (as of 2026-12-23)
function unreadableOf(failure: { what: Words; next?: Words }): ReplayProblem {
  return {
    found: 'unreadable',
    why: failure.what,
    ...(failure.next === undefined ? {} : { next: failure.next })
  };
}

// How a snapshot is read after the run at a commit: the base's of a gate with the definitions a
// person is shown where two databases differ (`ReplayInput.display`), the head's never
function snapshotOptionsOf(at: Side, input: ReplayInput): { display?: true } {
  return at === 'base' && input.display === true ? { display: true } : {};
}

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
    snapshotOptionsOf(at, input)
  );
  return 'problem' in read
    ? { problem: unreadableOf(read.problem) }
    : { snapshot: read.snapshot, ...migrated };
}

// What the base's run comes to when its install or migrate command failed (as of 2026-12-23): an
// empty database when the failure ended with an exit code, the caller says the migrations are a
// project's first ones (`ReplayInput.firstMigrations`, asked after the failure and never for any
// other) and the failed command made no table in the schemas compared, no enum type, and none of
// the schemas the config lists; else the failure itself, which stands also when the database can't
// be read. A replay the caller has stopped ends as stopped, asking nothing and reading nothing
async function baseAfterFailure(
  problem: ReplayProblem,
  input: ReplayInput,
  existed: Existing
): Promise<ReplayedCommit | { problem: ReplayProblem }> {
  // 1. Only a command of the base that ended with an exit code, and a replay not stopped
  if (!failedAtStartWithExit(problem)) {
    return { problem };
  }
  if (stopped(input)) {
    return STOPPED;
  }

  // 2. The caller's word that the migrations are first ones
  if (input.firstMigrations?.() !== true) {
    return { problem };
  }

  // 3. The database as the failed command left it, read the way the base's snapshot always is
  const read = await readSnapshot(
    input.settings,
    readSchemasOf(input),
    snapshotOptionsOf('base', input)
  );
  if ('problem' in read) {
    return { problem };
  }

  // 4. Nothing it made that the comparison would see: no table (those a snapshot leaves out are
  // not in its list), no enum type and no schema of the config's list that the database did not
  // hold before anything ran. A schema outside the list (a tool's own, such as drizzle's) never
  // counts. `madeNothingToCompare` (`pipeline/judge.ts`) holds a whole run to the same rule, so
  // the two stay in step (as of 2026-12-23)
  const { snapshot } = read;
  const madeEnum = snapshot.enums.some(
    (made) =>
      !existed.enums.some((had) => had.namespace === made.namespace && had.name === made.name)
  );
  const madeSchema = snapshot.schemas.some(
    (made) => input.schemas.includes(made) && !existed.schemas.includes(made)
  );
  if (snapshot.tables.length > 0 || madeEnum || madeSchema) {
    return { problem };
  }
  return { snapshot, exit: problem.ended.code, output: problem.output };
}

// A head command's failure, with the base's failed step and exit code added when the base was taken
// as an empty database (`CommandProblem.baseTakenAsEmpty`, as of 2026-12-23): a head command that
// ended with an exit code, a signal or a time limit; any other problem, and an interrupt, as it is
function afterEmptyBase(
  problem: ReplayProblem,
  base: CommandProblem & { ended: EndedByExit }
): ReplayProblem {
  if (problem.found !== 'command' || problem.ended.found === 'interrupted') {
    return problem;
  }
  return { ...problem, baseTakenAsEmpty: { step: base.step, code: base.ended.code } };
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
 * A project's first migrations have a base that holds none, so the install or the migrate command
 * may fail there for want of a folder or a lock file. When that command ended with an exit code
 * (never a signal, a time limit or an interrupt), the caller says the migrations are first ones
 * (`input.firstMigrations`, asked only after such a failure, as of 2026-12-23) and the failed
 * command made no table in the schemas compared, no enum type, and none of the schemas the config
 * lists (a table a snapshot leaves out is not one; an enum type or a schema the database held
 * before anything ran is not made; a schema outside the list, a tool's own, never counts), the
 * base is taken as an empty database: that read is the base's snapshot, the caller is told
 * (`input.onBaseEmpty`), the head is replayed on the same database as always, and
 * `baseTakenAsEmpty` is `true`. A head command that fails then stops the replay with its own
 * problem, which carries the base's failed step and exit code (`CommandProblem.baseTakenAsEmpty`).
 *
 * @param input - What to replay and where ({@link ReplayInput}); `onStart` is told as each
 * commit's run begins, and `stop` is asked at each step's edge (as of 2026-11-28).
 * @returns What the database held before, the run at each commit and whether the base was taken
 * as an empty database (`baseTakenAsEmpty`); or why the replay stopped, as data
 * ({@link ReplayProblem}): the database holds a table in the schemas compared or can't be read
 * (with the connection's own next step when it has one, as of 2026-12-23), a ref names no commit,
 * or a command failed, timed out, was interrupted or was ended by a signal, with the end of its
 * output, or the caller's `stop` ended it (`stopped`).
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
    return { problem: unreadableOf(first.problem) };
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

  // 5. The base and the head checked out, and the base's migrations run, then the head's. A base
  // whose command failed with an exit code may be taken as an empty database (`baseAfterFailure`),
  // the caller told before the head begins; the head's own failure then stands as it is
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
      const ran = await replayAt('base', input.base, baseFolder, input, context);
      const before = 'problem' in ran ? await baseAfterFailure(ran.problem, input, existed) : ran;
      if ('problem' in before) {
        return before;
      }
      const baseTakenAsEmpty = 'problem' in ran;
      if (baseTakenAsEmpty) {
        input.onBaseEmpty?.();
      }
      const after = await replayAt('head', input.head, headFolder, input, context);
      if ('problem' in after) {
        // The head's own failure, told which command of the base failed first and how: what it
        // made is still in the database (an interrupt says nothing of the commands, so none)
        return baseTakenAsEmpty && 'problem' in ran && failedAtStartWithExit(ran.problem)
          ? { problem: afterEmptyBase(after.problem, ran.problem) }
          : after;
      }
      return { existed, before, after, baseTakenAsEmpty };
    }
  );

  // 6. The checkouts' problem, or what the work gave
  return 'problem' in checked ? { problem: checkoutProblem(checked.problem) } : checked.result;
}
