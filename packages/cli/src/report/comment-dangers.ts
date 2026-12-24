// What the pull request comment says after its Dangers group (as of 2026-11-30): what the approver
// is to check when the pull request accepts dangers, the next step of a failed review, and, folded,
// the entries to copy into the file of accepted dangers, each under the number of its danger

import type { Accepting } from '../acceptance/accepting.ts';
import { dangerKeysOf } from '../acceptance/finding-keys.ts';
import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { ReviewRecord } from '../review/types.ts';
import { fileLines } from './accepting.ts';
import { htmlText } from './comment-fold.ts';
import type { CommentItem } from './comment-items.ts';
import { JOB_SUMMARY_WORDS } from './constants.ts';
import { codeFence } from './markdown-words.ts';
import { howMany } from './plural.ts';
import { acceptedTally } from './review-words.ts';

// The lines that tell the approver what the pull request accepts, when it accepts anything: the
// dangers a new entry accepts, which this pull request decides, and apart from them those an
// entry from before it accepts, which only still hold. Each is left out when there is none
function reviewerLines(record: ReviewRecord): string[] {
  const { fresh, earlier } = acceptedTally(record);
  const accepts = `**This pull request accepts ${howMany(fresh, 'danger')}.** Approve it only if each reason holds.`;
  const before = `**${howMany(earlier, 'danger')} ${earlier === 1 ? 'is' : 'are'} accepted by an entry from before this pull request.** Check that ${earlier === 1 ? 'its' : 'their'} reason still holds for this change.`;
  return [...(fresh === 0 ? [] : [accepts, '']), ...(earlier === 0 ? [] : [before, ''])];
}

// The next step of a failed review, in one line: fix the dangers that block, or accept them by
// adding the entries to the file (creating the file with them when the head commit holds none),
// with the link to how to accept a danger, in the manual of the record's own version (as of
// 2026-12-07); with no entries to name, only to fix them
function nextLine(
  blocking: number,
  file: string,
  newFile: boolean,
  hasEntries: boolean,
  version: string
): string {
  // 1. The words for one danger or for several
  const one = blocking === 1;
  const fix = `fix the ${one ? 'danger' : 'dangers'}`;
  if (!hasEntries) return `**Next:** ${fix}.`;

  // 2. What to do with the entries, then the link
  const entries = one ? 'this entry' : 'these entries';
  const how = newFile
    ? `by creating ${inlineCode(file)} with ${entries}`
    : `by adding ${entries} to ${inlineCode(file)}`;
  return `**Next:** ${fix}, or accept ${one ? 'it' : 'them'} ${how} ([how to accept a danger](${manualPage(version, MANUAL_PAGES.acceptedDangers)})).`;
}

// The entries `Accepting.entries` holds, one block of lines for each entry: a list item starts at
// its `- ` line and goes on in the lines indented under it
function entryBlocks(entries: readonly string[]): string[][] {
  const blocks: string[][] = [];
  for (const line of entries) {
    const last = blocks.at(-1);
    if (line.startsWith('- ') || last === undefined) blocks.push([line]);
    else last.push(line);
  }
  return blocks;
}

// The entries to copy, each as its lines under a `# Danger N` comment with the number of its danger
// in the Dangers group, in the order of the numbers. The entries are in the findings' order, one
// for each danger no entry accepts that the file can name (`entryLines`), but for those an entry
// the base branch has removed names, so each is paired with its finding by that order
function numberedEntries(
  record: ReviewRecord,
  accepting: Accepting,
  dangers: readonly CommentItem[]
): string[][] {
  // 1. The dangers that have an entry, in the findings' order, and the entries as blocks
  const removed = new Set(accepting.removed.map(({ at }) => at));
  const named = record.findings.filter(
    (finding, at) =>
      finding.accepted === null && dangerKeysOf(finding) !== undefined && !removed.has(at)
  );
  const blocks = entryBlocks(accepting.entries);
  if (blocks.length !== named.length) {
    throw new Error(
      `entries to copy: ${blocks.length}, dangers that no entry accepts: ${named.length}`
    );
  }

  // 2. Each entry with the number of its danger in the group, which is where the item is
  const numbered = named.map((finding, at) => {
    const place = dangers.findIndex((item) => item.finding === finding);
    if (place < 0) throw new Error(`the danger ${finding.code} is no item of the Dangers group`);
    return { number: place + 1, block: blocks[at] ?? [] };
  });
  numbered.sort((a, b) => a.number - b.number);

  // 3. Each entry under its comment
  return numbered.map(({ number, block }) => [`# Danger ${number}`, ...block]);
}

/**
 * Counts the entries to copy, the ones `afterDangersLines` folds away, which a comment too long is
 * cut to fewer of.
 *
 * @param accepting - What the run tells of the accepted dangers.
 * @returns How many entries there are; none when every danger is accepted.
 */
export function entryTotal(accepting: Accepting): number {
  return entryBlocks(accepting.entries).length;
}

// The entries to copy as the lines of the yaml block: the first `shown` entries each under its
// number, then, when some are left out, a comment that counts them, as the file holds them (two
// spaces in, `dangers:` first for a new file)
function entriesYaml(
  record: ReviewRecord,
  accepting: Accepting,
  dangers: readonly CommentItem[],
  shown: number,
  inSummary: boolean
): string[] {
  const entries = numberedEntries(record, accepting, dangers);
  const cut = entries.length - Math.min(shown, entries.length);
  const where = inSummary ? '' : `, in ${JOB_SUMMARY_WORDS}`;
  return fileLines(
    [
      ...entries.slice(0, entries.length - cut).flat(),
      ...(cut === 0 ? [] : [`# and ${cut} more entries${where}`])
    ],
    accepting.newFile
  );
}

/**
 * Writes what follows the Dangers group of the comment, each part ending with a blank line:
 *
 * - the lines for the approver when the pull request accepts dangers: `**This pull request accepts
 *   1 danger.** Approve it only if each reason holds.` for the dangers a new entry accepts, and
 *   `**1 danger is accepted by an entry from before this pull request.** Check that its reason
 *   still holds for this change.` for those an earlier entry accepts (`are` and `their` for
 *   several);
 * - for a failed review, `**Next:** fix the dangers, or accept them by adding these entries to
 *   `bfloo/accepted-dangers.yaml` ([how to accept a danger](<the page>)).`, counting the dangers no
 *   entry accepts (`creating … with` for a file the head commit lacks; with no entry to name, only
 *   `**Next:** fix the dangers.`);
 * - and, folded away, `Entries to copy into bfloo/accepted-dangers.yaml`: one `yaml` block of
 *   the entries exactly as the file holds them (two spaces in, `dangers:` first for a new file),
 *   each under a `# Danger N` comment with the number its danger has in the group. They are the
 *   last thing a comment too long is cut of: only the first `shown` are kept then, and the block
 *   ends with `# and 2 more entries, in this run's job summary` (a code block holds no link), or,
 *   in the job summary's own text, `# and 2 more entries`.
 *
 * @param record - The review record.
 * @param accepting - What the run tells of the accepted dangers: the file as the comment names it
 * (its path from the repository's root), the entries to copy and whether the file is new.
 * @param dangers - The items of the Dangers group, in the order they are numbered; none for a
 * record with no danger.
 * @param shown - How many entries to show; left out: all.
 * @param inSummary - Whether the text is the job summary's, whose closing comment only counts;
 * left out: the comment's.
 * @returns The lines; none for a pass with no danger accepted.
 */
export function afterDangersLines(
  record: ReviewRecord,
  accepting: Accepting,
  dangers: readonly CommentItem[],
  shown: number = Number.POSITIVE_INFINITY,
  inSummary: boolean = false
): string[] {
  // 1. What the approver is to check
  const approver = reviewerLines(record);

  // 2. Nothing more after a pass
  if (record.outcome !== 'failed') return approver;

  // 3. The next step, and the entries to copy folded under it when there are any
  const hasEntries = accepting.entries.length > 0;
  const blocking = record.counts.danger - record.counts.accepted;
  const next = [
    nextLine(blocking, accepting.file, accepting.newFile, hasEntries, record.bflooVersion),
    ''
  ];
  if (!hasEntries) return [...approver, ...next];
  return [
    ...approver,
    ...next,
    '<details>',
    `<summary>Entries to copy into <code>${htmlText(accepting.file)}</code></summary>`,
    '',
    ...codeFence(entriesYaml(record, accepting, dangers, shown, inSummary), 'yaml'),
    '',
    '</details>',
    ''
  ];
}
