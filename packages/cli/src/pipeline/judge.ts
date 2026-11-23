// What `bfloo review` and `bfloo gate` both do between finding the commits and building their
// record, in the two halves the gate's target read separates (as of 2026-11-23): the migrations
// replayed, or the run ended as one that could not be made; and what the head's migrations did
// judged. Each command's own steps (the gate reaching its target first and reading it after, the
// review's merge base, files and comment) stay in the command, around these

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
import type { PipelineOptions } from './options.ts';
import { refusal } from './refusal.ts';
import { replayShown } from './replaying.ts';
import type { ReplayNames, RunCommand } from './types.ts';

/** What judging the replay gives: the parts of a record that come from it, and the texts' own. */
export interface Judged extends Acceptance {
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
 * Replays the team's migrations from the base commit to the head commit on the throwaway database,
 * each step a line of the checklist, or ends the run when the replay can't be made. It finishes
 * the checklist only for a run it ends: the command finishes it after its own steps, as the gate
 * reads its target after the replay, as the last step of the checklist.
 *
 * @param input - What the replay is given.
 * @param input.options - The options both commands share: the team's commands, the time limit, the
 * variable for the address and the image; `base` is the name the base's step is shown by.
 * @param input.repo - The repository's root.
 * @param input.baseCommit - Where the replay starts: the merge base for a review, the commit
 * deployed for a gate.
 * @param input.headCommit - The head's full hash.
 * @param input.headName - The head as the report names it.
 * @param input.shell - The environment the team's commands start from: the process's for a review,
 * the gate's without the variables its target is reached by.
 * @param input.throwaway - The database's address and settings (`throwawayOf`), or `start`.
 * @param input.shown - The run's checklist; none shows nothing.
 * @param input.format - `text` for a person, `json` when the command was given `--json`.
 * @param input.command - The command that is running.
 * @returns The database after each commit; or what the run ends with: a run that could not be
 * made, said in the form asked for.
 */
export async function replayOrRefuse(input: {
  options: Pick<
    PipelineOptions,
    'base' | 'migrate' | 'install' | 'urlVariable' | 'timeLimit' | 'postgresImage'
  >;
  repo: string;
  baseCommit: string;
  headCommit: string;
  headName: string;
  shell: Readonly<Record<string, string | undefined>>;
  throwaway: Parameters<typeof replayShown>[1];
  shown: Checklist | undefined;
  format: Format;
  command: RunCommand;
}): Promise<Replayed | { outcome: Outcome }> {
  // 1. The migrations replayed from the base commit, each step a line of the checklist
  const { options, shown } = input;
  const names: ReplayNames = { base: options.base, head: input.headName };
  const replayed = await replayShown(
    {
      repo: input.repo,
      base: input.baseCommit,
      head: input.headCommit,
      command: options.migrate,
      shell: input.shell,
      timeLimit: options.timeLimit,
      ...(options.install === undefined ? {} : { install: options.install }),
      ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
    },
    input.throwaway,
    options.postgresImage,
    shown,
    names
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
 * @returns The changes, the findings, what was accepted, the tables each snapshot leaves out and
 * what the texts add (`acceptingOf`).
 */
export function judge(input: {
  replayed: Replayed;
  file: AcceptedFile;
  database?: string;
  entryDatabase?: string;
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
    ...(input.entryDatabase === undefined ? {} : { entryDatabase: input.entryDatabase })
  });
  return {
    changes,
    findings,
    ...acceptance,
    baseLeftOut: before.snapshot.leftOut,
    headLeftOut: after.snapshot.leftOut
  };
}
