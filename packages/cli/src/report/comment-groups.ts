// The groups of the pull request comment drawn as Markdown (as of 2026-11-30): each group's title
// with its icon and count, a heading for each schema, and the items as one numbered list whose
// numbers run through the whole group; cut to the room the comment has, never in a title's count

import { inlineCode } from '../review/inline-code.ts';
import { iconMarkdown } from './comment-images.ts';
import type { CommentItem, CommentItems } from './comment-items.ts';
import { COMMENT_GROUPS, COMMENT_RULE, GROUP_MORE_RESERVE_CHARS } from './constants.ts';

/**
 * The line that stands for the items a cut list leaves out: it counts them and says the review
 * record holds every one.
 *
 * @param count - How many items were left out.
 * @returns The line, a bullet of a list.
 */
export function moreLine(count: number): string {
  return `- and ${count} more, see the review record`;
}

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
 * The items are cut to the room, leading ones kept, the rest of the group counted in a closing
 * line (`moreLine`); every group after a cut shows its title and that line only. A title and its
 * count are never cut, and neither is `after`.
 *
 * @param groups - The groups that have items, in the comment's order (`commentItems`).
 * @param version - The CLI's version, which decides the ref the icons are read at.
 * @param room - The characters the groups may take, titles, items and `after` all counted.
 * @param after - The lines to put after the Dangers group.
 * @returns The lines, each group ending with a blank line.
 */
export function groupLines(
  groups: readonly CommentItems[],
  version: string,
  room: number,
  after: readonly string[]
): string[] {
  // 1. What is not cut comes off the room first: the titles, what follows the dangers and the
  // line each group may end with
  const titles = groups.map(
    (entry) => `### ${iconMarkdown(COMMENT_GROUPS[entry.group].icon, version)} ${titleWords(entry)}`
  );
  const fixed =
    titles.reduce((sum, title) => sum + title.length + 2, 0) +
    after.reduce((sum, line) => sum + line.length + 1, 0) +
    groups.length * GROUP_MORE_RESERVE_CHARS;
  let remaining = room - fixed;
  let cut = false;

  // 2. Each group: its title, as many items as the room holds, the count of the rest
  const lines: string[] = [];
  groups.forEach((entry, at) => {
    // The rule before the first plain group that follows a judged one
    const before = groups[at - 1];
    const startsPlain = !COMMENT_GROUPS[entry.group].judged;
    if (startsPlain && before !== undefined && COMMENT_GROUPS[before.group].judged) {
      lines.push(COMMENT_RULE, '');
    }
    lines.push(titles[at] ?? '', '');

    // The items that fit, a schema's heading before the first of it
    let shown = 0;
    let schema: string | undefined;
    for (const [index, item] of entry.items.entries()) {
      if (cut) break;
      const drawn = itemLines(item, index + 1, item.schema !== schema);
      const cost = drawn.reduce((sum, line) => sum + line.length + 1, 0);
      if (cost > remaining) {
        cut = true;
        break;
      }
      remaining -= cost;
      lines.push(...drawn);
      schema = item.schema;
      shown += 1;
    }
    if (shown < entry.items.length) lines.push(moreLine(entry.items.length - shown), '');

    // What follows the dangers
    if (entry.group === 'danger') lines.push(...after);
  });
  return lines;
}
