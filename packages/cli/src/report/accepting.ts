// How a text of `bfloo review` or `bfloo gate` shows what the run tells of the project's accepted
// dangers (`Accepting`, made by `acceptance/accepting.ts`): what to do about the dangers nothing
// accepts (the next step, the entries to paste as the block under it, a gate's way at deploy and
// the link), the lines the comment's fence takes, and the hint of changes not committed

import { displayWidth } from '@bfloo/terminal';

import type { Accepting } from '../acceptance/accepting.ts';
import { DANGERS_KEY } from '../acceptance/constants.ts';
import { hung, verbatim } from '../output/layout.ts';
import { nextStep } from '../output/next-step.ts';
import { asDim, mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import { acceptedDangersLink } from './accepted-dangers-link.ts';
import { flush, type FlushLine } from './assemble.ts';
import { ENTRY_INDENT, RULE_CHARACTER, RULE_MIN_WIDTH } from './constants.ts';
import { acceptDangerWords, deployWords, uncommittedWords } from './review-words.ts';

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
 * words are `acceptDangerWords`'s.
 *
 * @param via - `review` or `gate`: a gate adds its deploy line, a review never names the option.
 * @param dangers - How many dangers no entry accepts.
 * @param accepting - What the run tells of the accepted dangers: the file, the entries to paste
 * and whether the file is new.
 * @param version - The version of bfloo that made the record, whose manual the link opens
 * (`ReviewRecord.bflooVersion`).
 * @returns The lines. With no entries to show: the next step, which then says only to fix the
 * dangers, and a gate's deploy line, but no block and no link.
 */
export function acceptingAdvice(
  via: 'review' | 'gate',
  dangers: number,
  accepting: Accepting,
  version: string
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
    acceptedDangersLink(version)
  ];
}

/**
 * The note that the project's file has changes the run does not read (as of 2026-11-23), a line
 * for the text of a review or a gate, above its next step.
 *
 * @param accepting - What the run tells of the accepted dangers.
 * @param via - `review` or `gate`.
 * @param head - The head as the report names it.
 * @param commit - The head's commit, in full.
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
