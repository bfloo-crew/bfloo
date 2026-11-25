// What `bfloo review` and `bfloo gate` both do between finding the commits and building their
// record, in the two halves the gate's target read separates (as of 2026-11-23): the migrations
// replayed, or the run ended as one that could not be made (a replay that stopped, or one that made
// no tables, as of 2026-11-23); and what the head's migrations did judged. Each command's own
// steps (the gate reaching its target first and reading it after, the review's merge base, files
// and comment) stay in the command, around these

import { type Acceptance, acceptingOf } from '../acceptance/accepting.ts';
import { diffSnapshots } from '../diff/compare.ts';
import type { Change } from '../diff/types.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Finding } from '../findings/types.ts';
import type { Outcome } from '../output/types.ts';
import type { Format } from '../program/types.ts';
import type { Replayed } from '../replay/types.ts';
import type { AcceptedFile } from './accepted-dangers.ts';
import type { Checklist } from './checklist.ts';
import { replayImageOf } from './expected-major.ts';
import type { PipelineOptions } from './options.ts';
import { refusal } from './refusal.ts';
import { noTablesProblem } from './replay-problem.ts';
import { type ReplayedOn, replayShown, type ServerReader } from './replaying.ts';
import type { EnvironmentGiven, ReplayExpectation, ReplayNames, RunCommand } from './types.ts';

// How entries are matched to findings, as `acceptingOf` takes it (`exact` or `final_type`): read
// from it because `pipeline` may not import `review`, where `MatchKind` is declared (the table in
// `eslint.config.js`; as of 2026-11-23)
type Matching = Parameters<typeof acceptingOf>[0]['matching'];

/** What judging the replay gives: the parts of a record that come from it, and the texts' own. */
export interface Judged extends Acceptance {
  /** The throwaway server's version as it names it, such as `16.11`, which the record holds. */
  postgresVersion: string;
  /** What the head's migrations changed, from the database after the base to after the head. */
  changes: Change[];
  /** The destructive and risky steps among them. */
  findings: Finding[];
  /** The tables the snapshot at the base leaves out. */
  baseLeftOut: Replayed['before']['snapshot']['leftOut'];
  /** The tables the snapshot at the head leaves out. */
  headLeftOut: Replayed['after']['snapshot']['leftOut'];
}

/**
 * Tells a replay that made nothing to compare: neither snapshot, the base's or the head's, holds a
 * table or a table left out (a migration tool's own bookkeeping table is one, so a project whose
 * tool made only that is not this). A migrate command that does nothing, or one that migrates a
 * database other than the one it was given, ends like this at both commits with exit code 0 and
 * would pass for ever. A first migration (tables at the head alone) and tables dropped (at the
 * base alone) are not this. Enum types are not looked at: a migrate command whose only work is
 * `CREATE TYPE` is refused too (a choice, as of 2026-11-23: a project's migrations make tables).
 * Pure.
 *
 * @param replayed - The database after each commit (`replayShown`).
 * @returns `true` when the four lists, the tables and the left-out tables at each commit, are all
 * empty.
 */
export function madeNoTables(replayed: Replayed): boolean {
  return [replayed.before, replayed.after].every(
    ({ snapshot }) => snapshot.tables.length === 0 && snapshot.leftOut.length === 0
  );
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
 * @param input.expected - What the replay is told of the PostgreSQL major the throwaway must run,
 * and why (`ReplayExpectation`): the database a gate checks, or for a review what
 * `chooseReviewMajor` chose, which a database given may leave to that database's own major. It
 * chooses the image bfloo starts and is what the throwaway's own major is held to.
 * @param input.repo - The repository's root.
 * @param input.startCommit - Where the replay starts: the merge base for a review, the commit
 * deployed for a gate.
 * @param input.headCommit - The head's full hash.
 * @param input.headName - The head as the report names it.
 * @param input.shell - What bfloo's own programs run with, docker and git: the process's, whole,
 * for both commands.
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
 * @returns The database after each commit and the PostgreSQL version it ran on; or what the run
 * ends with: a run that could not be made, said in the form asked for, as a replay that stopped,
 * a throwaway on another PostgreSQL major than expected, or a migrate command that made no tables
 * (`madeNoTables`: exit 4, `replay_failed`).
 */
export async function replayOrRefuse(input: {
  options: Pick<
    PipelineOptions,
    'start' | 'startOption' | 'migrate' | 'install' | 'urlVariable' | 'timeLimit' | 'postgresImage'
  >;
  expected: ReplayExpectation;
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
}): Promise<ReplayedOn | { outcome: Outcome }> {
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
      command: options.migrate,
      shell: input.shell,
      environment: input.environment,
      timeLimit: options.timeLimit,
      ...(options.install === undefined ? {} : { install: options.install }),
      ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
    },
    input.throwaway,
    { image: replayImageOf(input.expected, options.postgresImage), expected: input.expected },
    shown,
    names,
    input.readVersion,
    input.given
  );

  // 2. A replay that stopped ends the run, the checklist finished first
  if ('problem' in replayed) {
    await shown?.finish();
    return {
      outcome: refusal(
        replayed.kind,
        [replayed.problem],
        input.format,
        input.command,
        shown?.shows() === true
      )
    };
  }

  // 3. A replay that made no tables at either commit ends the run the same way: a command that
  // does nothing is no pass, and there is nothing to compare
  if (madeNoTables(replayed)) {
    await shown?.finish();
    const problem = noTablesProblem({
      command: options.migrate,
      base: { name: options.start, commit: input.startCommit },
      head: { name: input.headName, commit: input.headCommit },
      ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable }),
      ...(input.given === undefined ? {} : { given: input.given })
    });
    return {
      outcome: refusal(
        'replay_failed',
        [problem],
        input.format,
        input.command,
        shown?.shows() === true
      )
    };
  }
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
 * @returns The PostgreSQL version the replay ran on, the changes, the findings, what was accepted,
 * the tables each snapshot leaves out and what the texts add (`acceptingOf`).
 */
export function judge(input: {
  replayed: ReplayedOn;
  file: AcceptedFile;
  database?: string;
  entryDatabase?: string;
  matching?: Matching;
}): Judged {
  // 1. What the head's migrations did, and the destructive and risky steps among it
  const { before, after } = input.replayed;
  const changes = diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true });
  const findings = findingsOf(changes);

  // 2. The dangers the file accepts among them, and what the texts add
  const acceptance = acceptingOf({
    file: input.file,
    findings,
    ...(input.database === undefined ? {} : { database: input.database }),
    ...(input.entryDatabase === undefined ? {} : { entryDatabase: input.entryDatabase }),
    ...(input.matching === undefined ? {} : { matching: input.matching })
  });
  return {
    postgresVersion: input.replayed.postgresVersion,
    changes,
    findings,
    ...acceptance,
    baseLeftOut: before.snapshot.leftOut,
    headLeftOut: after.snapshot.leftOut
  };
}
