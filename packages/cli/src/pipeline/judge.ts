// What `bfloo review` and `bfloo gate` both do between finding the commits and building their
// record, in the halves the gate's target read separates (as of 2026-11-23): the migrations
// replayed, or the run ended as one that could not be made (a replay that stopped); the run ended
// when no listed schema was found or the replay made nothing to compare (no table, enum type or
// schema, as of 2026-12-03), which a command asks once every database is read (as of
// 2026-11-28); and what the head's migrations did judged. Each command's own steps (the gate
// reaching its target first and reading it after, the review's merge base, files and comment) stay
// in the command, around these

import { type Acceptance, acceptingOf } from '../acceptance/accepting.ts';
import { diffSnapshots } from '../diff/compare.ts';
import { steadyParentOf } from '../diff/partition-parents.ts';
import type { Change } from '../diff/types.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Finding } from '../findings/types.ts';
import type { Format } from '../program/types.ts';
import type { Replayed } from '../replay/types.ts';
import type { RunSnapshots } from '../review/types.ts';
import type { AcceptedFile } from './accepted-dangers.ts';
import type { Checklist } from './checklist.ts';
import { noneListedProblem } from './compared-schemas.ts';
import { replayImageOf } from './expected-major.ts';
import type { PipelineOptions } from './options.ts';
import { refused } from './refusal.ts';
import { noTablesProblem } from './replay-problem.ts';
import { type LockTaker, type ReplayedOn, replayShown, type ServerReader } from './replaying.ts';
import type {
  EnvironmentGiven,
  Refused,
  ReplayExpectation,
  ReplayNames,
  RunCommand
} from './types.ts';

// How entries are matched to findings, as `acceptingOf` takes it (`exact` or `final_type`): read
// from it because `pipeline` may not import `review`, where `MatchKind` is declared (the table in
// `eslint.config.js`; as of 2026-11-23)
type Matching = Parameters<typeof acceptingOf>[0]['matching'];

/** What judging the replay gives: the parts of a record that come from it, and the texts' own. */
export interface Judged extends Acceptance {
  /** The throwaway server's version as it names it, such as `16.11`, which the record holds. */
  engineVersion: string;
  /** What the head's migrations changed, from the database after the base to after the head. */
  changes: Change[];
  /** The two snapshots the changes were diffed from, which the record writes their SQL with. */
  snapshots: RunSnapshots;
  /** The destructive and risky steps among them. */
  findings: Finding[];
  /** The tables the snapshot at the base leaves out. */
  baseLeftOut: Replayed['before']['snapshot']['leftOut'];
  /** The tables the snapshot at the head leaves out. */
  headLeftOut: Replayed['after']['snapshot']['leftOut'];
}

/**
 * Lists the schemas the migrations made: the ones a snapshot after the base's migrations or after
 * the head's has and the throwaway did not hold before anything ran (`Replayed.existed`), so a
 * schema a database given had already is never one. PostgreSQL's own schemas and bfloo's are never
 * in a snapshot's list. Pure.
 *
 * @param replayed - What the database held before, and after each commit (`replayShown`).
 * @returns The schemas' names, listed or not: those the head's snapshot has, in the byte order a
 * snapshot lists them in, then those only the base's has (made at the base and dropped at the
 * head).
 */
export function schemasMade(replayed: Replayed): string[] {
  // The schemas the database had before anything ran are not made by the migrations
  const had = new Set(replayed.existed.schemas);
  const after = [...replayed.after.snapshot.schemas, ...replayed.before.snapshot.schemas];
  return [...new Set(after.filter((name) => !had.has(name)))];
}

/**
 * Tells a replay that made nothing to compare: the migrations made no table, no table left out
 * and no enum type in the schemas compared, and no schema that is listed. A table counts when
 * either snapshot, the base's or the head's, holds it (a migration tool's own bookkeeping table is
 * one when it is kept in a listed schema, so a project whose tool made only that is not this); an
 * enum type counts when either holds one the throwaway did not hold before (`Replayed.existed`;
 * one an extension made is not in a snapshot); a listed schema counts when either holds it and
 * the throwaway did not before (`schemasMade`: `public`, which every fresh database has, or any
 * schema a database given had already, is never one). What is in a schema the config does not list
 * is not seen, and nor is anything in bfloo's own namespace, which every read takes beside the
 * list and which a throwaway given may hold. A migrate command that does nothing, or one that
 * migrates a database other than the one it was given, ends like this at both commits with exit
 * code 0 and would pass for ever. A first migration (something at the head alone) and tables
 * dropped (at the base alone) are not this; a migration that makes only an enum type or only a
 * schema is not this either, though the diff lists no change for a schema (as of 2026-12-03).
 * Domains, roles, functions, views and the like are not tracked, so a command whose only work is
 * one of those is this. The replay holds a failed command of the base to the same rule when it
 * decides to take the base as an empty database (`baseAfterFailure` in `replay/replay.ts`: no
 * table in the schemas compared, no enum type, none of the schemas the config lists, as of
 * 2026-12-23), so the two stay in step: a change to one is a change to the other. Pure.
 *
 * @param replayed - What the database held before, and after each commit (`replayShown`).
 * @param schemas - The schemas compared: the config's list for the run's database.
 * @returns `true` when, in the schemas in `schemas` alone, neither commit made a table, a left-out
 * table, an enum type or a schema.
 */
export function madeNothingToCompare(replayed: Replayed, schemas: readonly string[]): boolean {
  // Something counts when its schema is one of those compared
  const compared = new Set(schemas);
  const hadEnum = ({ namespace, name }: { namespace: string; name: string }) =>
    replayed.existed.enums.some((had) => had.namespace === namespace && had.name === name);
  const madeSomething = [replayed.before, replayed.after].some(
    ({ snapshot }) =>
      snapshot.tables.some(({ namespace }) => compared.has(namespace)) ||
      snapshot.leftOut.some(({ namespace }) => compared.has(namespace)) ||
      snapshot.enums.some((made) => compared.has(made.namespace) && !hadEnum(made))
  );
  return !madeSomething && !schemasMade(replayed).some((name) => compared.has(name));
}

/**
 * Ends a run in which none of the schemas the config lists is in the databases it read as one that
 * could not be made: exit 4, `config`. The migrations ran, so a name is misspelt or a schema is
 * never made, and there is nothing to compare. A command calls it once every database is read,
 * and before `noTablesRefusal`, which would otherwise say a misspelt schema holds no table. The
 * checklist is finished by the command first. Pure.
 *
 * @param input - What the run has.
 * @param input.listed - The schemas the config lists for the run's database, in its order.
 * @param input.compared - The listed schemas some database read has (`RecordSchemas.compared`).
 * @param input.format - `text` for a person, `json` when the command was given `--json`.
 * @param input.command - The command that is running.
 * @param input.checklistShown - Whether a checklist was shown, so the error follows a blank line.
 * @returns The refusal, said in the form asked for, with its problem as data (`Refused`); or
 * `undefined` when at least one listed schema was compared.
 */
export function noneListedRefusal(input: {
  listed: readonly string[];
  compared: readonly string[];
  format: Format;
  command: RunCommand;
  checklistShown: boolean;
}): Refused | undefined {
  // 1. A schema was compared: nothing to refuse
  if (input.compared.length > 0) return undefined;

  // 2. None of the listed names is in a database read: the run's problem, said as a config's
  return refused(
    'config',
    noneListedProblem(input.listed),
    input.format,
    input.command,
    input.checklistShown
  );
}

/**
 * Ends a run whose migrate command made nothing to compare in the schemas compared
 * (`madeNothingToCompare`: no table, no enum type and no schema) as one that could not be made:
 * exit 4, `replay_failed`, since a command that does nothing is no pass and there is nothing to
 * compare. When the command made a schema the config does not list, the problem names it and every
 * schema the config lists, and says to check that the command found the migrations before listing
 * it (as of 2026-12-03). A command calls it after `replayOrRefuse` and after its own
 * refusal of a run in which none of the schemas listed is in a database read (a name misspelt, or
 * a schema never made), so that refusal comes first; a gate calls it once its target is read too,
 * so a target that holds a listed schema does not turn a command that does nothing into drift (as
 * of 2026-11-28). The checklist is finished by the command first. Pure.
 *
 * @param input - What the run has.
 * @param input.replayed - The database after each commit (`replayOrRefuse`).
 * @param input.schemas - The schemas compared: the config's list for the run's database.
 * @param input.options - The options the problem names: the migrate command, the name of the start
 * and the variable the address was passed in.
 * @param input.startCommit - Where the replay started.
 * @param input.headCommit - The head's full hash.
 * @param input.headName - The head as the report names it.
 * @param input.given - What a gate's commands were given, as data; left out for a review.
 * @param input.format - `text` for a person, `json` when the command was given `--json`.
 * @param input.command - The command that is running.
 * @param input.checklistShown - Whether a checklist was shown, so the error follows a blank line.
 * @returns The refusal, said in the form asked for, with its problem as data (`Refused`, as of
 * 2026-11-30); or `undefined` when the replay made a table, an enum type or a schema in the
 * schemas compared.
 */
export function noTablesRefusal(input: {
  replayed: Replayed;
  schemas: readonly string[];
  options: Pick<PipelineOptions, 'start' | 'migrate' | 'urlVariable'>;
  startCommit: string;
  headCommit: string;
  headName: string;
  given?: EnvironmentGiven;
  format: Format;
  command: RunCommand;
  checklistShown: boolean;
}): Refused | undefined {
  // 1. Something was made: nothing to refuse
  const { options, replayed, schemas } = input;
  if (!madeNothingToCompare(replayed, schemas)) return undefined;

  // 2. The schemas the command made that the config does not list; the next step names every
  // schema the config lists, so a listed schema only a target holds never leaves it empty
  const listed = new Set(schemas);
  const unlisted = schemasMade(replayed).filter((name) => !listed.has(name));

  // 3. A command that made nothing is the run's problem, said as a replay that failed
  const problem = noTablesProblem({
    command: options.migrate,
    ...(unlisted.length === 0 ? {} : { made: { unlisted, listed: schemas } }),
    base: { name: options.start, commit: input.startCommit },
    head: { name: input.headName, commit: input.headCommit },
    ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable }),
    ...(input.given === undefined ? {} : { given: input.given })
  });
  return refused('replay_failed', problem, input.format, input.command, input.checklistShown);
}

/**
 * Replays the team's migrations from the start commit to the head commit on the throwaway database,
 * each step a line of the checklist, or ends the run when the replay can't be made. It finishes
 * the checklist only for a run it ends: the command finishes it after its own steps, as the gate
 * reads its target after the replay, as the last step of the checklist.
 *
 * @param input - What the replay is given.
 * @param input.options - The options both commands share: the team's commands, the time limit, the
 * variable for the address and the image, if one was given (else the pinned image of the expected
 * major is started, `replayImageOf`); `start` is the name the first step is shown by.
 * @param input.imageFromConfig - Whether `options.engineImage` is the config's `image` and not the
 * option's (as of 2026-11-28), so a throwaway of another major is told how to change the config;
 * left out for the option's.
 * @param input.expected - What the replay is told of the PostgreSQL major the throwaway must run,
 * and why (`ReplayExpectation`): the database a gate checks, or for a review what
 * `chooseReviewMajor` chose, which a database given may leave to that database's own major. It
 * chooses the image bfloo starts and is what the throwaway's own major is held to; for a gate it
 * also carries the encoding of the database the gate checks, which the throwaway is held to too
 * (`ExpectedMajor`, as of 2026-12-11).
 * @param input.schemas - The schemas to compare: the config's list for the database the run
 * checks, which every snapshot of the replay reads and the emptiness check counts the tables of
 * (as of 2026-11-28).
 * @param input.repo - The repository's root.
 * @param input.startCommit - Where the replay starts: the merge base for a review, the commit
 * deployed for a gate.
 * @param input.headCommit - The head's full hash.
 * @param input.headName - The head as the report names it.
 * @param input.shell - What bfloo's own programs run with, docker and git: the process's, whole
 * for a review, less the target's variables for a gate (`withoutTarget`).
 * @param input.environment - What the team's commands start from: a review's whole shell, a gate's
 * small environment (`gateEnvironmentOf`); the replay leaves libpq's variables out of either.
 * @param input.given - What a gate's commands were given, as data, for an error that names one to
 * say what it had; left out for a review, whose errors say nothing of it.
 * @param input.throwaway - The database's address and settings (`throwawayOf`), or `start`.
 * @param input.shown - The run's checklist; none shows nothing.
 * @param input.format - `text` for a person, `json` when the command was given `--json`.
 * @param input.command - The command that is running.
 * @param input.readVersion - What reads the throwaway server's version (`readServer` when left
 * out); a spec gives a fake.
 * @param input.takeLock - What takes the lock on a throwaway database that was given (`takeLock`
 * of `@bfloo/database` when left out); a spec that gives a made-up address gives a fake.
 * @param input.display - Whether the snapshot after the start commit holds the definitions a
 * person is shown where two databases differ (`ReplayInput.display`): a gate's, which compares it
 * with its target's; left out: no.
 * @returns The database after each commit and the PostgreSQL version it ran on; or what the run
 * ends with: a run that could not be made, said in the form asked for, as a replay that stopped or
 * a throwaway on another PostgreSQL major than expected, with its problem as data (`Refused`, as
 * of 2026-11-30). A migrate command that made nothing to compare is not judged here: the command
 * does it once every database is read (`noTablesRefusal`).
 */
export async function replayOrRefuse(input: {
  options: Pick<
    PipelineOptions,
    'start' | 'startOption' | 'migrate' | 'install' | 'urlVariable' | 'timeLimit' | 'engineImage'
  >;
  imageFromConfig?: boolean;
  expected: ReplayExpectation;
  schemas: readonly string[];
  repo: string;
  startCommit: string;
  headCommit: string;
  headName: string;
  shell: Readonly<Record<string, string | undefined>>;
  environment: Readonly<Record<string, string | undefined>>;
  given?: EnvironmentGiven;
  throwaway: Parameters<typeof replayShown>[1];
  shown: Checklist | undefined;
  format: Format;
  command: RunCommand;
  readVersion?: ServerReader;
  takeLock?: LockTaker;
  display?: boolean;
}): Promise<ReplayedOn | Refused> {
  // 1. The migrations replayed from the start commit, each step a line of the checklist; the
  // replay's `base` is the end it starts from, whichever command named it
  const { options, shown } = input;
  const names: ReplayNames = {
    base: options.start,
    startWord: options.startOption,
    head: input.headName
  };
  const replayed = await replayShown(
    {
      repo: input.repo,
      base: input.startCommit,
      head: input.headCommit,
      schemas: input.schemas,
      command: options.migrate,
      shell: input.shell,
      environment: input.environment,
      timeLimit: options.timeLimit,
      ...(input.display === true ? { display: true } : {}),
      ...(options.install === undefined ? {} : { install: options.install }),
      ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
    },
    input.throwaway,
    {
      image: replayImageOf(input.expected, options.engineImage),
      from:
        options.engineImage === undefined
          ? 'pinned'
          : input.imageFromConfig === true
            ? 'config'
            : 'option',
      expected: input.expected
    },
    shown,
    names,
    input.readVersion,
    input.given,
    undefined,
    input.takeLock
  );

  // 2. A replay that stopped ends the run, the checklist finished first
  if ('problem' in replayed) {
    await shown?.finish();
    return refused(
      replayed.kind,
      replayed.problem,
      input.format,
      input.command,
      shown?.shows() === true
    );
  }

  // 3. A replay that made tables or not is judged by the command once every database is read
  // (`noTablesRefusal`)
  return replayed;
}

/**
 * Judges what the head's migrations did: the two snapshots compared as one database, the
 * destructive and risky steps found among the changes, and the dangers the project's file accepts
 * matched to them. Pure.
 *
 * @param input - What the run has.
 * @param input.replayed - The database after each commit (`replayOrRefuse`).
 * @param input.file - The accepted dangers as `acceptedDangersOf` read them.
 * @param input.database - The run's database by its name in the config, which an entry's
 * `database` is matched to; left out for none.
 * @param input.entryDatabase - The database the entries to paste name; left out for none.
 * @param input.matching - How entries are matched to findings (`matchDangers`): `exact` for a
 * review, `final_type` for the gate, whose net change from the commit deployed to the head may
 * span several pull requests; left out: `exact`.
 * @returns The PostgreSQL version the replay ran on, the changes and the two snapshots they were
 * diffed from (which the record writes the SQL of each change with), the findings, what was
 * accepted, the tables each snapshot leaves out and what the texts add (`acceptingOf`).
 */
export function judge(input: {
  replayed: ReplayedOn;
  file: AcceptedFile;
  database?: string;
  entryDatabase?: string;
  matching?: Matching;
}): Judged {
  // 1. What the head's migrations did, and the destructive and risky steps among it; whether a key
  // counts NULLs as equal is read from the index behind it in the head's snapshot, and a partition
  // that stays one tells what its partitioned table's finding already says in that finding
  const { before, after } = input.replayed;
  const changes = diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true });
  const findings = findingsOf(
    changes,
    (table, constraint) =>
      after.snapshot.tables.some(
        (held) =>
          held.namespace === table.namespace &&
          held.name === table.name &&
          held.trees.constraints.some(
            (trees) => trees.name === constraint && trees.backing?.nullsNotDistinct === true
          )
      ),
    (table) => steadyParentOf(before.snapshot, after.snapshot, table)
  );

  // 2. The dangers the file accepts among them, and what the texts add
  const acceptance = acceptingOf({
    file: input.file,
    findings,
    ...(input.database === undefined ? {} : { database: input.database }),
    ...(input.entryDatabase === undefined ? {} : { entryDatabase: input.entryDatabase }),
    ...(input.matching === undefined ? {} : { matching: input.matching })
  });
  return {
    engineVersion: input.replayed.engineVersion,
    changes,
    snapshots: { before: before.snapshot, after: after.snapshot },
    findings,
    ...acceptance,
    baseLeftOut: before.snapshot.leftOut,
    headLeftOut: after.snapshot.leftOut
  };
}
