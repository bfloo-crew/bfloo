// What a text of `bfloo review` or `bfloo gate` needs to tell of the project's accepted dangers
// beyond what the record holds: where the file is as a person is shown it, the entries to paste
// for the dangers nothing accepts, and the entries that nearly name one; and the one place a run
// turns the file's entries and its findings into both

import { ACCEPTED_DANGERS_FILE } from '../acceptance/constants.ts';
import { entryLines } from '../acceptance/entry-text.ts';
import { matchDangers, type NearMiss } from '../acceptance/match.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import type { Finding } from '../findings/types.ts';
import { edged } from '../output/layout.ts';
import type { Line } from '../output/types.ts';
import type { FileAcceptance } from '../review/types.ts';

/** What a report tells of the accepted dangers, besides what each finding's `accepted` holds. */
export interface Accepting {
  /**
   * The project's file of accepted dangers as a person is shown its path, from where bfloo runs:
   * what the rows, the verdict and the next step name, with the line of an entry. The PR comment
   * replaces it with the path from the repository's root (`commands/review/command.ts`).
   */
  file: string;
  /**
   * The lines of the entries that would accept the dangers nothing accepts (`entryLines`), to be
   * pasted under `dangers:`; none when every danger is accepted.
   */
  entries: readonly string[];
  /** The dangers nothing accepts that an entry nearly names, with that entry. */
  nearMisses: readonly NearMiss[];
}

/** The accepting of a report given nothing to tell: the usual file, no entries, no near misses. */
export const NO_ACCEPTING: Accepting = {
  file: ACCEPTED_DANGERS_FILE,
  entries: [],
  nearMisses: []
};

/**
 * What a run tells of the project's accepted dangers once its findings are known: the dangers the
 * file accepts, for the record, and what the texts add.
 *
 * @param input - What the run has.
 * @param input.file - The file as `acceptedDangersOf` read it: its entries, the lines of those the
 * base's file already holds, its path from the repository's root and as a person is shown it.
 * @param input.findings - The run's findings.
 * @param input.database - The run's database, by its name in the config, which an entry's
 * `database` is matched to; left out for a review that names none.
 * @param input.entryDatabase - The database the entries to paste name; left out: none.
 * @returns The dangers the file accepts, each with its entry as the record holds it, and the
 * {@link Accepting} for the texts: the entries to paste are those of the dangers it does not
 * accept.
 */
export function acceptingOf(input: {
  file: {
    entries: readonly AcceptedDanger[];
    earlier: readonly number[];
    path: string;
    shown: string;
  };
  findings: readonly Finding[];
  database?: string;
  entryDatabase?: string;
}): { accepted: FileAcceptance[]; accepting: Accepting } {
  // 1. Which dangers the entries accept, and which they nearly name
  const { file, findings } = input;
  const matched = matchDangers(findings, file.entries, input.database);

  // 2. Each accepted danger with where its entry is, why it is safe and whether the entry is new:
  // it is not when the base's file already held it
  const accepted = matched.accepted.map(({ finding, entry }) => ({
    finding,
    entry: {
      path: file.path,
      line: entry.line,
      reason: entry.reason,
      new: !file.earlier.includes(entry.line)
    }
  }));

  // 3. The entries to paste for the dangers no entry accepts
  const unaccepted = findings.filter(
    (finding) => !matched.accepted.some((match) => match.finding === finding)
  );
  return {
    accepted,
    accepting: {
      file: file.shown,
      entries: entryLines(unaccepted, input.entryDatabase),
      nearMisses: matched.nearMisses
    }
  };
}

/**
 * The entries to paste, as the block under a next step: each line behind the dim edge a fix and a
 * tool's output are shown behind, never wrapped, so it is copied as it is.
 *
 * @param entries - The lines of the entries (`entryLines`).
 * @returns The lines of the block; none for no entries.
 */
export function entryBlock(entries: readonly string[]): Line[] {
  return entries.map(edged);
}
