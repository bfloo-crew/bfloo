// The groups of the pull request comment drawn as Markdown (as of 2026-11-30): each group's title
// with its icon and count, a heading for each schema, and the items as one numbered list whose
// numbers run through the whole group; a group may show only its first items, never a title's count

import { inlineCode } from '../review/inline-code.ts';
import { iconMarkdown } from './comment-images.ts';
import type { CommentItem, CommentItems } from './comment-items.ts';
import { moreLine } from './comment-more.ts';
import { COMMENT_GROUPS, COMMENT_RULE } from './constants.ts';
import type { CommentShown } from './types.ts';

// A group's title as its count and its word: `3 Dangers`, `1 Note`; for the dangers of a group
// that has accepted ones, `2 Dangers, 1 accepted`
function titleWords(items: CommentItems): string {
  const { plural, singular } = COMMENT_GROUPS[items.group];
  const count = items.items.length;
  const accepted = items.items.filter(
    (item) => item.finding !== undefined && item.finding.accepted !== null
  ).length;
  const told = `${count} ${count === 1 ? singular : plural}`;
  return accepted === 0 ? told : `${told}, ${accepted} accepted`;
}

// The lines of one item: its number and words, then each note as a bullet nested in it, then a
// blank line; the heading of its schema first when it starts one
function itemLines(item: CommentItem, number: number, heading: boolean): string[] {
  // A note is indented as far as the item's words start, so it stays inside the item when the
  // number has two digits or more (`10. ` is four characters, `1. ` three)
  const marker = `${number}. `;
  return [
    ...(heading ? [`#### Changes to ${inlineCode(item.schema)} schema`, ''] : []),
    `${marker}${item.text}`,
    ...item.notes.map((note) => `${' '.repeat(marker.length)}- ${note}`),
    ''
  ];
}

/**
 * Draws the groups of the comment, each as a level-3 title (the group's icon, its count and its
 * word: `3 Dangers`, `2 Dangers, 1 accepted`), then for each schema a level-4 heading `Changes to
 * `ref` schema` and its items as numbered entries, the numbers running through the whole group,
 * across schemas. A `---` stands before the first group of plain changes when a judged group
 * (dangers, warnings, notes) came before it. What follows the Dangers group (`after`) is drawn
 * right after it.
 *
 * A group shows the first items `shown` says, the rest counted in a closing line (`moreLine`); the
 * title and its count are never cut, and neither is `after`.
 *
 * @param groups - The groups that have items, in the comment's order (`commentItems`).
 * @param version - The CLI's version, which decides the ref the icons are read at.
 * @param shown - How many items each group shows; a group it does not name shows all.
 * @param after - The lines to put after the Dangers group.
 * @param runUrl - The run's address, which the closing line of a cut group links to; left out:
 * plain words.
 * @param inSummary - Whether the text is the job summary's, whose closing lines only count
 * (`moreLine`); left out: the comment's.
 * @returns The lines, each group ending with a blank line.
 */
export function groupLines(
  groups: readonly CommentItems[],
  version: string,
  shown: CommentShown,
  after: readonly string[],
  runUrl?: string,
  inSummary: boolean = false
): string[] {
  const lines: string[] = [];
  groups.forEach((entry, at) => {
    // 1. The rule before the first plain group that follows a judged one, then the title
    const before = groups[at - 1];
    const startsPlain = !COMMENT_GROUPS[entry.group].judged;
    if (startsPlain && before !== undefined && COMMENT_GROUPS[before.group].judged) {
      lines.push(COMMENT_RULE, '');
    }
    const { icon } = COMMENT_GROUPS[entry.group];
    lines.push(`### ${iconMarkdown(icon, version)} ${titleWords(entry)}`, '');

    // 2. The items the group shows, a schema's heading before the first of it, and the count of
    // the rest
    const count = Math.min(shown[entry.group] ?? entry.items.length, entry.items.length);
    let schema: string | undefined;
    for (const [index, item] of entry.items.slice(0, count).entries()) {
      lines.push(...itemLines(item, index + 1, item.schema !== schema));
      schema = item.schema;
    }
    if (count < entry.items.length) {
      lines.push(moreLine(entry.items.length - count, runUrl, inSummary), '');
    }

    // 3. What follows the dangers
    if (entry.group === 'danger') lines.push(...after);
  });
  return lines;
}
