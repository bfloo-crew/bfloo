// What a run tells of the project's accepted dangers once its findings are known, and the one place
// a run turns the file's entries and its findings into both: the dangers the file accepts, for the
// record, and what the texts of `bfloo review` and `bfloo gate` add beyond it (moved here from
// `report` on 2026-11-23: it matches entries to findings and draws nothing)

import type { Finding } from '../findings/types.ts';
import type { FileAcceptance, MatchKind } from '../review/types.ts';
import { ACCEPTED_DANGERS_FILE } from './constants.ts';
import { entryLines } from './entry-text.ts';
import { matchDangers, type NearMiss, type SkippedMatch } from './match.ts';
import type { AcceptedDanger } from './types.ts';

/** What a report tells of the accepted dangers, besides what each finding's `accepted` holds. */
export interface Accepting {
  /**
   * The project's file of accepted dangers as a person is shown its path, from where bfloo runs:
   * what the rows and the next step name, with the line of an entry. The PR comment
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
  /**
   * The dangers nothing accepts that an entry for another database names exactly, with that entry
   * (as of 2026-11-23).
   */
  skipped: readonly SkippedMatch[];
  /**
   * Whether the head commit holds no file of accepted dangers, so the next step says to create it
   * and the entries to paste are the whole new file, `dangers:` first (as of 2026-11-24).
   */
  newFile: boolean;
  /**
   * Whether the working folder's file has changes the commit does not hold, which the text hints
   * at; never the pull request comment (as of 2026-11-23).
   */
  uncommitted: boolean;
}

/** The accepting of a report given nothing to tell: the usual file, nothing more. */
export const NO_ACCEPTING: Accepting = {
  file: ACCEPTED_DANGERS_FILE,
  entries: [],
  nearMisses: [],
  skipped: [],
  newFile: false,
  uncommitted: false
};

/** What a run makes of the file's entries and its findings: for the record, and for the texts. */
export interface Acceptance {
  /** The dangers the file accepts, each with its entry as the record holds it. */
  accepted: FileAcceptance[];
  /** What the texts add to the record. */
  accepting: Accepting;
}

/**
 * What a run tells of the project's accepted dangers once its findings are known: the dangers the
 * file accepts, for the record, and what the texts add.
 *
 * @param input - What the run has.
 * @param input.file - The file as `acceptedDangersOf` read it: its entries, the lines of those the
 * base's file already holds, whether the head commit holds it (`exists`; left out: it does),
 * whether the working folder's has changes not committed (`uncommitted`; left out: none), its path
 * from the repository's root and as a person is shown it.
 * @param input.findings - The run's findings.
 * @param input.database - The run's database, by its name in the config, which an entry's
 * `database` is matched to; left out for a review that names none.
 * @param input.entryDatabase - The database the entries to paste name; left out: none.
 * @param input.matching - How the run matches entries to findings (`matchDangers`): `exact` for a
 * review, `final_type` for the gate, which accepts a type change by its final type alone; left
 * out: `exact`. An entry that matched by the final type holds its own `from` in the record.
 * @returns The dangers the file accepts, each with how its entry matched and the entry as the
 * record holds it, and the {@link Accepting} for the texts: the entries to paste are those of the
 * dangers it does not accept.
 */
export function acceptingOf(input: {
  file: {
    entries: readonly AcceptedDanger[];
    earlier: readonly number[];
    exists?: boolean;
    uncommitted?: boolean;
    path: string;
    shown: string;
  };
  findings: readonly Finding[];
  database?: string;
  entryDatabase?: string;
  matching?: MatchKind;
}): Acceptance {
  // 1. Which dangers the entries accept, and which they nearly name
  const { file, findings } = input;
  const matched = matchDangers(findings, file.entries, input.database, input.matching);

  // 2. Each accepted danger with where its entry is, why it is safe and whether the entry is new:
  // it is not when the base's file already held it
  const accepted = matched.accepted.map(({ finding, entry, match }) => {
    // The entry's own `from` is told for a match by the final type, where it may differ
    const from = match === 'final_type' ? entry.keys.from : undefined;
    return {
      finding,
      match,
      entry: {
        path: file.path,
        line: entry.line,
        reason: entry.reason,
        new: !file.earlier.includes(entry.line),
        ...(from === undefined ? {} : { from })
      }
    };
  });

  // 3. The entries to paste for the dangers no entry accepts
  const unaccepted = findings.filter(
    (finding) => !matched.accepted.some((match) => match.finding === finding)
  );
  return {
    accepted,
    accepting: {
      file: file.shown,
      entries: entryLines(unaccepted, input.entryDatabase),
      nearMisses: matched.nearMisses,
      skipped: matched.skipped,
      newFile: file.exists === false,
      uncommitted: file.uncommitted ?? false
    }
  };
}
