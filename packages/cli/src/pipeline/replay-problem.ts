// A replay that stopped, said in a person's words as a problem of the run (`RunProblem`): which of
// the team's commands failed and how it ended, a database that isn't empty or can't be read, a
// commit git can't check out; and a replay that ran and made no tables, which says too what a
// command made that the config does not list (as of 2026-12-03)

import { withoutEscapes } from '@bfloo/terminal';
import {
  asCommand,
  asKey,
  asName,
  asPath,
  asVariable,
  joinedWords,
  say,
  sentence,
  type Words
} from '@bfloo/words';

import { commitWords, shortCommit } from '../lib/git.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { DEFAULT_URL_VARIABLE, MS_PER_MINUTE, MS_PER_SECOND } from '../replay/constants.ts';
import { blankOut } from '../replay/environment.ts';
import { failedAtStartWithExit } from '../replay/failed-at-start.ts';
import type { BaseFailure, Ended, NotEmptyProblem, ReplayProblem } from '../replay/types.ts';
import { commaWords } from './compared-schemas.ts';
import {
  COMMAND_OUTPUT_HEADING,
  DATABASE_VARIABLE,
  FIRST_MIGRATIONS_DOCS,
  FIRST_MIGRATIONS_SEE,
  LINES_SHOWN,
  MIGRATE_COMMAND_DOCS,
  MIGRATE_COMMAND_SEE
} from './constants.ts';
import type { PoolerName } from './pooler-address.ts';
import { noGitProblem, unknownRefProblem } from './repository.ts';
import { givenDatabaseNext } from './throwaway-lock.ts';
import type { EnvironmentGiven, ReplayNames, RunField, RunProblem } from './types.ts';

/**
 * A time limit in the unit `--time-limit` takes: whole minutes, as `10 minutes` or `1 minute`. A
 * limit that is not a whole number of minutes (a caller other than `--time-limit`) is said in
 * seconds, never as a fraction of a minute.
 *
 * @param limit - The limit in milliseconds.
 * @returns The limit in words, such as `10 minutes`, `1 minute` or `1 s`.
 */
export function limitWords(limit: number): string {
  const minutes = limit / MS_PER_MINUTE;
  if (Number.isInteger(minutes) && minutes > 0) {
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  return `${limit / MS_PER_SECOND} s`;
}

// How a command that did not succeed ended, as the value of the `ended` field
function endedWords(ended: Ended): Words {
  switch (ended.found) {
    case 'exit':
      return say`exit code ${String(ended.code)}`;
    case 'timed_out':
      return say`past its time limit of ${limitWords(ended.limit)}`;
    case 'signal':
      return ended.signal === null ? say`a signal` : say`a signal (${ended.signal})`;
    case 'interrupted':
      return say`stopped, as the run was interrupted`;
  }
}

// What to do about a command that did not succeed: the time limit's, when it ran past it; to run
// again, when the run was interrupted; else to run the command by itself where it failed
function commandNext(ended: Ended, name: string): Words {
  switch (ended.found) {
    case 'timed_out':
      return say`make it finish sooner, or raise ${asCommand('--time-limit')}.`;
    case 'interrupted':
      return say`run it again.`;
    default:
      return say`run the command in a clean checkout of ${asName(name)} to see why.`;
  }
}

// How each recognised pooler is called in the hint of a failed migrate command, and what it asks
// for instead: Supabase's direct address is IPv6 only, which GitHub's hosted runners lack, so its
// session pooler (the same host on port 5432, which keeps a session) is named too
const POOLER_WORDS: Record<PoolerName, { name: string; give: string }> = {
  neon: { name: "Neon's pooled host", give: "Give the database's direct address there." },
  supabase: {
    name: "Supabase's pooler on port 6543",
    give: "Give the database's direct address there, or its session pooler (the same host on port 5432)."
  }
};

// What a failed migrate command is told besides what to do about the command (as of 2026-11-28),
// when the throwaway address is a transaction pooler bfloo recognises: a pooler lends a server
// connection for one transaction and keeps no session, and many migrate tools take session-level
// advisory locks, so the tool may need an address that keeps one. Nothing for a command that was
// only interrupted
function poolerHint(ended: Ended, pooler: PoolerName | undefined): Words {
  if (pooler === undefined || ended.found === 'interrupted') {
    return [];
  }
  const { name, give } = POOLER_WORDS[pooler];
  return say` The address in ${asVariable(DATABASE_VARIABLE)} is ${name}, a transaction pooler, which keeps no session, and many migrate tools take session-level advisory locks, which need one. ${give}`;
}

// What a database that is not empty holds, as the value of the `holds` field: how many tables, in
// the schemas compared, and every one by its qualified name, marked as a name and never cut
function heldWords(tables: NotEmptyProblem['tables']): Words {
  const count = tables.length === 1 ? 'a table' : `${tables.length} tables`;
  const names = commaWords(tables.map(({ namespace, name }) => asName(`${namespace}.${name}`)));
  return say`${count} in the schemas compared: ${names}`;
}

// The field that says what a gate's command had (as of 2026-11-23): the variables it was given,
// each marked as a variable and never a value, those `--pass-env` asked for that the shell does
// not set, and how to pass more; none for a review, which tells nothing
function environmentFields(given: EnvironmentGiven | undefined): RunField[] {
  if (given === undefined) {
    return [];
  }
  const missing =
    given.notSet.length === 0
      ? []
      : say`; ${joinedWords(given.notSet.map(asVariable))} ${given.notSet.length === 1 ? 'is' : 'are'} not set`;
  return [
    {
      label: 'environment',
      value: sentence([
        joinedWords(given.names.map(asVariable)),
        missing,
        '; pass more with ',
        asCommand('--pass-env')
      ])
    }
  ];
}

/**
 * Says that the migrate command ran at both commits and made no tables, as a problem of the run
 * (as of 2026-11-23): a command that does nothing, or reads another variable than the address it
 * was given, passes at both commits and leaves nothing to compare, so the run is no pass.
 *
 * @param input - What the run knows.
 * @param input.command - The migrate command, as given.
 * @param input.urlVariable - The variable the address was passed in; left out: `DATABASE_URL`.
 * @param input.base - The base: the name the report gives it and the commit the replay started from.
 * @param input.head - The head: the name the report gives it and its commit.
 * @param input.given - What a gate's commands were given; left out for a review's, which
 * says nothing of it.
 * @param input.made - The schemas the command made that the config does not list (as of
 * 2026-12-03): `unlisted`, at least one, and `listed`, every schema the config lists, which the
 * next step says it made nothing in; left out when it made none, which keeps the text above.
 * @returns The problem: the command, both commits, how it ended (`exit code 0 at both`, as a
 * command that failed is a problem of its own), the schemas made that the config does not list
 * (`made`) when there are some, what a gate's command had (`environment`), and the page that tells
 * what a migrate command must do. Its next step is to check that the command runs the migrations
 * on the database in the variable; when `made` is given it is to check that the command found the
 * migrations, and to list the schema if they make things in it. It never tells anyone to list a
 * schema because the tool keeps its own table there: that table would count as made, and a command
 * that found no migrations would pass for ever.
 */
export function noTablesProblem(input: {
  command: string;
  urlVariable?: string;
  given?: EnvironmentGiven;
  made?: { unlisted: readonly string[]; listed: readonly string[] };
  base: { name: string; commit: string };
  head: { name: string; commit: string };
}): RunProblem {
  return {
    what: say`the migrate command made no tables`,
    fields: [
      // The line as a failed command's is shown: the password of an address in it blanked
      { label: 'command', value: [asCommand(blankOut(input.command, []))] },
      {
        label: 'commits',
        value: [
          `${commitWords(input.base.name, input.base.commit)} and ${commitWords(input.head.name, input.head.commit)}`
        ]
      },
      { label: 'ended', value: say`exit code 0 at both` },
      ...(input.made === undefined
        ? []
        : [{ label: 'made', value: madeWords(input.made.unlisted) }]),
      ...environmentFields(input.given)
    ],
    next:
      input.made === undefined
        ? say`check that the command runs your migrations on the database in ${asVariable(input.urlVariable ?? DEFAULT_URL_VARIABLE)}.`
        : listNext(input.made),
    see: { see: MIGRATE_COMMAND_SEE, url: MIGRATE_COMMAND_DOCS }
  };
}

// The value of the `made` field: the schemas the command made that the config does not list, each
// marked as a name, with the reason it made nothing to compare
function madeWords(unlisted: readonly string[]): Words {
  const names = joinedWords(unlisted.map(asName));
  return say`${unlisted.length === 1 ? 'schema' : 'schemas'} ${names}, which the config does not list`;
}

// What to do when the command made schemas the config does not list: it ran, so first check that
// it found the migrations, then list the schema if they make things in it. It never tells anyone
// to list a schema because the tool keeps its own table there: that table would count as made, and
// a command that found no migrations would pass for ever. The parentheses name every schema the
// config lists, so they are never empty
function listNext(made: { unlisted: readonly string[]; listed: readonly string[] }): Words {
  const one = made.unlisted.length === 1;
  const listed = joinedWords(made.listed.map(asName));
  const where = joinedWords(made.unlisted.map(asName), 'or');
  return say`the command ran, but made nothing in the schemas the config lists (${listed}). Check that it found your migrations. If they make things in ${where}, list ${one ? 'it' : 'them'} under ${asKey('schemas')} in ${asPath(CONFIG_FILE)}.`;
}

// What a failed command is told when the migrations are a project's first ones (as of 2026-12-04):
// the commit it failed at holds none yet, which is a likely cause of a tool that finds nothing. It
// is said only for a failure that was not taken as an empty database (as of 2026-12-23): one where
// the command made a table, an enum type or a schema the config lists before it failed, so the
// replay can't go on from it
function firstMigrationsHint(name: string): Words {
  return say` If these are your first migrations, ${asName(name)} has none to run yet.`;
}

// What a failed head command is told when the base was taken as an empty database (as of
// 2026-12-23): the base's own command failed too, and what it made is still in the throwaway
// database, which the head's command found as it was. The step is always named
function baseFailedToo(name: string, failure: BaseFailure): Words {
  return say` The ${failure.step} command failed at ${asName(name)} too (exit code ${String(failure.code)}), which has no migrations yet: anything it made there is still in the throwaway database.`;
}

/** What else is known of a run that stopped, which `replayProblemOf` words. */
export interface ReplayContext {
  /**
   * The transaction pooler the throwaway's address is, when it is one bfloo recognises
   * (`poolerOf`); left out: none, or a replay that did not run on a given address.
   */
  pooler?: PoolerName;
  /**
   * Whether the migrations are a project's first ones: the start commit holds no migration file
   * and the head holds some (`areFirstMigrations`, as of 2026-12-04); left out: no. A failed
   * command of the start commit that made nothing is not a problem of the run then, since the
   * replay takes the start commit as an empty database (`ReplayInput.firstMigrations`, as of
   * 2026-12-23), so this is said only of one that made a table, an enum type or a schema the
   * config lists before it failed.
   */
  firstMigrations?: boolean;
}

/**
 * Says why a replay stopped, as a problem of the run.
 *
 * @param problem - Why, as data ({@link ReplayProblem}).
 * @param names - What the start commit and the head are called, which the commit of a failed
 * command is shown with: `ea37cc3 (main)`; and the word the start commit is called by in the
 * message (`base` or `deployed`).
 * @param given - What a gate's commands were given; left out for a review's, which says
 * nothing of it (as of 2026-11-23).
 * @param context - What else is known of the run (`ReplayContext`): the pooler and whether the
 * migrations are first ones; left out: neither.
 * @returns The problem: for a command, its line, commit (also as the problem's `commit`, the full
 * hash, as of 2026-11-30) and end, the field `printed: nothing`
 * when it printed nothing, what it had (`environment`, a gate's only), and the last lines of its
 * output (`LINES_SHOWN`). For a failed migrate command on a pooler, its next step also says that
 * many migrate commands need a direct address (not for the install command, nor for a command
 * that was only interrupted). For the install or the migrate command that ended with an exit code
 * at the start commit when the migrations are first ones (`ReplayContext.firstMigrations`, as of
 * 2026-12-04), its next step also says that the start commit may have none to run yet, before the
 * pooler's hint, and its `see` is the manual's section on it; in any other case it has no `see`.
 * For a head command that failed after the start commit was taken as an empty database
 * (`CommandProblem.baseTakenAsEmpty`, as of 2026-12-23), its next step ends with one more
 * sentence naming the start commit's failed step and exit code, and saying that what it made is
 * still in the throwaway database.
 * The replay stops with that problem only when the failed command made a table, an enum type or a
 * schema the config lists: one that made none is taken as an empty database (as of 2026-12-23).
 * For a database that can't be read, the next step is the connection's own when it has one, then
 * the choice of leaving the variable unset (`givenDatabaseNext`, as of 2026-12-23). For a
 * database that gave no answer in time right after the run's lock was taken through the same
 * address (`poolMayBeFull`, as of 2026-11-28), its `why` adds that a pooler may have no server
 * connection free beside the one the lock holds, and its next step is a pool of two or more server
 * connections or the direct address.
 */
export function replayProblemOf(
  problem: ReplayProblem,
  names: ReplayNames,
  given?: EnvironmentGiven,
  context: ReplayContext = {}
): RunProblem {
  switch (problem.found) {
    case 'command': {
      // The commit as a person knows it: its short hash, and the name it was asked for by
      const name = names[problem.at];
      const short = shortCommit(problem.ref);
      // What the commit is called in the message: the word of the start option for the replay's
      // first end, `head` for the second
      const word = problem.at === 'base' ? names.startWord : 'head';
      // What it printed once the escapes are out, none of it when only blanks and codes remain
      const printed = problem.output.split('\n').map(withoutEscapes);
      const lines = printed.every((line) => line.trim() === '') ? [] : printed;
      // Whether the first migrations are the likely cause: the start commit's command ended with
      // an exit code, and the migrations are first ones
      const firstHere = context.firstMigrations === true && failedAtStartWithExit(problem);
      return {
        what: say`the ${problem.step} command failed at the ${word} commit`,
        commit: problem.ref,
        fields: [
          { label: 'command', value: [asCommand(problem.command)] },
          { label: 'commit', value: [short === name ? short : `${short} (${name})`] },
          { label: 'ended', value: endedWords(problem.ended) },
          ...(lines.length === 0 ? [{ label: 'printed', value: ['nothing'] }] : []),
          ...environmentFields(given)
        ],
        output: { heading: COMMAND_OUTPUT_HEADING, lines, keep: LINES_SHOWN },
        next: sentence([
          commandNext(problem.ended, name),
          firstHere ? firstMigrationsHint(name) : [],
          problem.step === 'migrate' ? poolerHint(problem.ended, context.pooler) : [],
          problem.baseTakenAsEmpty === undefined
            ? []
            : baseFailedToo(names.base, problem.baseTakenAsEmpty)
        ]),
        ...(firstHere ? { see: { see: FIRST_MIGRATIONS_SEE, url: FIRST_MIGRATIONS_DOCS } } : {})
      };
    }
    case 'not_empty':
      return {
        what: say`the throwaway database is not empty`,
        fields: [
          { label: 'database', value: [asName(problem.database)] },
          { label: 'address', value: [problem.place] },
          { label: 'holds', value: heldWords(problem.tables) }
        ],
        next: say`set ${asVariable(DATABASE_VARIABLE)} to an empty PostgreSQL database: the replay runs your migrations on it.`
      };
    case 'unreadable':
      // A read that got no answer right after the lock was taken through the same address: a
      // pooler with one server connection has none free beside the one the lock holds
      if (problem.poolMayBeFull === true) {
        return {
          what: say`the throwaway database could not be read`,
          fields: [
            {
              label: 'why',
              value: sentence([
                problem.why,
                ", and a pooler may have no server connection free beside the one the run's lock holds"
              ])
            }
          ],
          next: say`give the pooler a pool of two or more server connections for this database (PgBouncer's ${asKey('default_pool_size')}), or set ${asVariable(DATABASE_VARIABLE)} to the database's direct address.`
        };
      }
      return {
        what: say`the throwaway database could not be read`,
        fields: [{ label: 'why', value: problem.why }],
        next: givenDatabaseNext(problem.next)
      };
    case 'no_git':
      return noGitProblem();
    case 'missing':
      // Both commands pass full hashes (`commitsOf` resolved them), so a ref is gone only in a
      // race, never for a shallow clone: no shallow hint is needed
      return unknownRefProblem(problem.ref, undefined, false);
    case 'checkout_failed':
      return {
        what: say`git could not check out the commits`,
        fields: [{ label: 'why', value: [problem.message] }],
        next: say`check the repository with ${asCommand('git fsck')}, then run it again.`
      };
    case 'stopped':
      // A stop is said by whoever asked for it, who knows why (`lockLostProblem`); this is the
      // words for a caller that did not
      return {
        what: say`the replay was stopped before it finished`,
        next: say`run it again.`
      };
  }
}
