// What a text of `bfloo review` or `bfloo gate` needs to tell of the project's accepted dangers
// beyond what the record holds: where the file is as a person is shown it, the entries to paste
// for the dangers nothing accepts, the entries that nearly name one or name one for another
// database, and a hint of changes not committed; and the one place a run turns the file's entries
// and its findings into both

import { displayWidth } from '@bfloo/terminal';

import { ACCEPTED_DANGERS_FILE, DANGERS_KEY } from '../acceptance/constants.ts';
import { entryLines } from '../acceptance/entry-text.ts';
import { matchDangers, type NearMiss, type SkippedMatch } from '../acceptance/match.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import type { Finding } from '../findings/types.ts';
import { hung, verbatim } from '../output/layout.ts';
import { nextStep } from '../output/next-step.ts';
import { asDim, mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import type { FileAcceptance } from '../review/types.ts';
import { acceptedDangersLink } from './accepted-dangers-link.ts';
import { flush, type FlushLine } from './assemble.ts';
import { ENTRY_INDENT, RULE_CHARACTER, RULE_MIN_WIDTH } from './constants.ts';
import { acceptDangerWords, deployWords, uncommittedWords } from './review-words.ts';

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
 * @returns The dangers the file accepts, each with its entry as the record holds it, and the
 * {@link Accepting} for the texts: the entries to paste are those of the dangers it does not
 * accept.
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
      nearMisses: matched.nearMisses,
      skipped: matched.skipped,
      newFile: file.exists === false,
      uncommitted: file.uncommitted ?? false
    }
  };
}

/**
 * What goes into the file, line by line (as of 2026-11-24): the entries two spaces in, under
 * `dangers:` when the head commit holds no file, so a copy is the file exactly. The one place the
 * pull request comment's fence takes its lines from; the terminal's block (`entryBlock`) gets the
 * same indent from the report's margin, `PART_INDENT`, which `ENTRY_INDENT` is made of.
 *
 * @param entries - The lines of the entries (`entryLines`), as `entryLines` writes them.
 * @param newFile - Whether the lines are the whole new file, `dangers:` first.
 * @returns The lines, none for no entries.
 */
export function fileLines(entries: readonly string[], newFile: boolean): string[] {
  if (entries.length === 0) return [];
  return [
    ...(newFile ? [`${DANGERS_KEY}:`] : []),
    ...entries.map((line) => `${ENTRY_INDENT}${line}`)
  ];
}

// A rule above or below the block: dim, never wrapped, `width` columns of the rule's character
function rule(width: number): Line {
  return verbatim([asDim(RULE_CHARACTER.repeat(width))]);
}

/**
 * The entries to paste, as the block under a next step (as of 2026-11-24): a blank line, a dim
 * rule, the lines as the file holds them, a dim rule and a blank line. The entries' two spaces
 * come from the report's assembling (`assembled` moves each line in two), and `dangers:`, first
 * for a new file, is marked to stay at the margin (`flush`), so what is between the rules pastes
 * with no change and no bar to take off. Never wrapped, never coloured. Each rule starts where
 * the entries do and is as wide as the widest entry, at least `RULE_MIN_WIDTH` columns.
 *
 * @param entries - The lines of the entries (`entryLines`).
 * @param newFile - Whether the lines are the whole new file, `dangers:` first.
 * @returns The lines of the block; none for no entries.
 */
export function entryBlock(entries: readonly string[], newFile = false): (Line | FlushLine)[] {
  // 1. No entries, no block
  if (entries.length === 0) return [];

  // 2. The rules are as wide as the widest line, at least the minimum
  const width = Math.max(RULE_MIN_WIDTH, ...entries.map((entry) => displayWidth(entry)));

  // 3. The rule, the new file's first line at the margin, the entries, the rule, a blank line
  return [
    [],
    rule(width),
    ...(newFile ? [flush(verbatim([`${DANGERS_KEY}:`]))] : []),
    ...entries.map((entry) => verbatim([entry])),
    rule(width),
    []
  ];
}

/**
 * What a report says to do about the dangers no entry accepts (as of 2026-11-24), the one place
 * both commands take it from: the next step, the entries to paste between rules, for a gate the
 * way to accept them at deploy, and the link to the page that tells how to accept a danger. The
 * words are `acceptDangerWords`'s, the pull request comment's too.
 *
 * @param via - `review` or `gate`: a gate adds its deploy line, a review never names the option.
 * @param dangers - How many dangers no entry accepts.
 * @param accepting - What the run tells of the accepted dangers: the file, the entries to paste
 * and whether the file is new.
 * @returns The lines. With no entries to show: the next step, which then says only to fix the
 * dangers, and a gate's deploy line, but no block and no link.
 */
export function acceptingAdvice(
  via: 'review' | 'gate',
  dangers: number,
  accepting: Accepting
): (Line | FlushLine)[] {
  // 1. The next step, which names an entry to paste only when there is one, and the gate's way
  // at deploy, which stays when the file cannot name the dangers (a gate's only way through)
  const hasEntries = accepting.entries.length > 0;
  const next = nextStep(
    acceptDangerWords(dangers, via, accepting.file, accepting.newFile, hasEntries)
  );
  const deploy = via === 'gate' ? [deployWords(dangers)] : [];

  // 2. With no entries to show: no block and no link
  if (!hasEntries) return [next, ...deploy];

  // 3. The block, the gate's way at deploy, and the link to how to accept a danger
  return [
    next,
    ...entryBlock(accepting.entries, accepting.newFile),
    ...deploy,
    acceptedDangersLink()
  ];
}

/**
 * The note that the project's file has changes the run does not read (as of 2026-11-23), a line
 * for the text of a review or a gate, above its next step.
 *
 * @param accepting - What the run tells of the accepted dangers.
 * @param via - `review` or `gate`.
 * @param head - The head as the report names it.
 * @param commit - The head's commit, as the report shows it.
 * @returns The line, marked as a note; none when the file has nothing uncommitted.
 */
export function uncommittedNote(
  accepting: Accepting,
  via: 'review' | 'gate',
  head: string,
  commit: string
): Line[] {
  if (!accepting.uncommitted) return [];
  return [hung([mark('note'), ' '], uncommittedWords(accepting.file, via, head, commit))];
}
