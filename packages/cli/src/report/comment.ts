// The pull request comment, in Markdown, rendered from a review record (rebuilt on 2026-11-30): the
// marker, a banner, the verdict's sentence, the compared line, the warning boxes, then the groups
// of what the pull request does (dangers, warnings, notes, and the plain changes), each item
// numbered and ending with its code as a link, and after the dangers the next step and the entries
// to copy. Below a rule stay what the comment held before: the schemas, what was checked, the
// references not checked and the tables left out. Its words are the terminal's
// (`report/review-words.ts`, `finding-parts.ts`, `change-parts.ts`); here every name is in a code
// span

import { plain } from '@bfloo/words';

import { type Accepting, NO_ACCEPTING } from '../acceptance/accepting.ts';
import type { ReviewRecord } from '../review/types.ts';
import { warningBoxes } from './comment-boxes.ts';
import { comparedMarkdown, type ComparedNames } from './comment-compared.ts';
import { afterDangersLines } from './comment-dangers.ts';
import { groupLines, moreLine } from './comment-groups.ts';
import { bannerMarkdown } from './comment-images.ts';
import { commentItems } from './comment-items.ts';
import { commentVerdict, verdictMarkdown } from './comment-verdict.ts';
import { imageNotUsedMarkdown } from './config-notes-markdown.ts';
import {
  BLOCK_RESERVE_CHARS,
  COMMENT_CONTINUATION,
  COMMENT_MARKER,
  COMMENT_MARKS,
  COMMENT_MAX_CHARS,
  COMMENT_RULE,
  COMMENT_WRAP_WIDTH
} from './constants.ts';
import type { FooterNotes } from './footer.ts';
import { wrappedMarkdown } from './markdown-wrap.ts';
import { wordFor } from './plural.ts';
import { referenceItems } from './references-markdown.ts';
import { LEFT_OUT_INTRO, leftOutSentence } from './report-words.ts';
import { schemasMarkdown } from './schemas-markdown.ts';
import {
  checkedWords,
  notCheckedWords,
  replayedWords,
  reviewReferencesWords,
  submodulesWords
} from './scope-words.ts';

// The line that stands for the references a cut list of them leaves out, saying the record holds
// every one (as of 2026-11-28)
function moreReferencesLine(count: number): string {
  return `- and ${count} more ${wordFor(count, 'reference')}, see the review record`;
}

// How many leading items fit in the room, with space kept for the "more" line when some are cut
function fitCount(items: string[], room: number, more: (count: number) => string): number {
  // 1. Everything fits
  const total = items.reduce((sum, item) => sum + item.length + 1, 0);
  if (total <= room) return items.length;

  // 2. The leading items that fit beside the "more" line (counted for all items: never too short)
  const limit = room - more(items.length).length - 1;
  let used = 0;
  let count = 0;
  for (const item of items) {
    used += item.length + 1;
    if (used > limit) break;
    count += 1;
  }
  return count;
}

// The items that fit in the room, then a "more" line for the rest when some were cut
function fitted(
  items: string[],
  room: number,
  more: (count: number) => string = moreLine
): string[] {
  const count = fitCount(items, room, more);
  if (count === items.length) return items;
  return [...items.slice(0, count), more(items.length - count)];
}

// The room left for items in the comment so far, with the given number of collapsed blocks still
// to come kept back
function roomLeft(lines: string[], blocks: number): number {
  return COMMENT_MAX_CHARS - (lines.join('\n').length + 1) - blocks * BLOCK_RESERVE_CHARS;
}

// What the run checked and what it did not, as one italic line, wrapped as the comment's lines are
// (as of 2026-11-23): the terminal's two sentences, which the footer says too, and last the one
// that says which PostgreSQL the replay ran on. A repository with git submodules has the footer's
// warning under them, as an italic line of its own after a blank line, its mark the comment's (as
// of 2026-11-23). The version says where its major came from when it was not the default, and the
// image the config gave, in the footer's words (as of 2026-11-28). Last, as a paragraph of its
// own, the note of an image the config names that the run did not use
function scopeLines(record: ReviewRecord, notes: FooterNotes): string[] {
  const replayed = replayedWords(record.engineVersion, notes.source, notes.image);
  const text = `_${plain(checkedWords())} ${plain(notCheckedWords())} ${plain(replayed)}_`;
  const warnings = [
    ...(record.submodules
      ? [
          wrappedMarkdown(
            `_${COMMENT_MARKS.warn} ${plain(submodulesWords())}_`,
            COMMENT_WRAP_WIDTH,
            ''
          )
        ]
      : [])
  ];
  const imageNotUsed =
    notes.imageNotUsed === undefined ? [] : [imageNotUsedMarkdown(notes.imageNotUsed)];
  return [
    ...wrappedMarkdown(text, COMMENT_WRAP_WIDTH, ''),
    ...[...warnings, ...imageNotUsed].flatMap((paragraph) => ['', ...paragraph])
  ];
}

// A collapsed block: the summary line, a blank line (so the list renders as Markdown), the lines
function details(summary: string, lines: string[]): string[] {
  return ['<details>', `<summary>${summary}</summary>`, '', ...lines, '</details>', ''];
}

/**
 * Renders the pull request comment from a record. Its first line is `COMMENT_MARKER`, so a later
 * run edits this comment instead of adding another. Then, each part a blank line apart:
 *
 * - the banner (`<picture>`, a narrow file and a wide one, the image of the verdict: passed,
 *   passed with dangers accepted, failed) and the sentence under it, real text that says the
 *   verdict where the image does not load (`verdictMarkdown`);
 * - the compared line, `Compared `feat/orders` with `main`` with the `compared` icon before it, the
 *   names the branches the run was given and links to GitHub when it was given the repository's
 *   address, else the two commits as seven characters (`comparedMarkdown`);
 * - the warning boxes (`warningBoxes`), GitHub's `> [!WARNING]` alerts: a schema the config lists
 *   that no migration makes, and the git submodules the pull request moves;
 * - the groups, in this order: Dangers, Warnings, Notes, a `---`, then Removed, Changed, Added (the
 *   rule only when a judged group comes before one); each a level-3 title with its icon and its
 *   count (`3 Dangers`, `2 Dangers, 1 accepted`), a level-4 heading `Changes to `ref` schema` for
 *   each schema in the config's order, and the items as one numbered list whose numbers run on
 *   across the schemas: the words of the finding or the change with the object's name in bold
 *   code, and for a finding its code as a link to its section of the findings page; a danger an
 *   entry of the file accepts keeps its place and says under it where and why
 *   (`commentItems`, `groupLines`);
 * - after the Dangers group, what the approver is to check, the next step of a failed review and
 *   the entries to copy, folded (`afterDangersLines`);
 * - below a `---`, what the comment held before it was rebuilt, until each part has its own place:
 *   the schemas compared and not, the line of what was checked and what was not, and, collapsed,
 *   the references not checked and the tables not compared.
 *
 * Every name and type a team wrote is in a code span, so none can break the comment or add HTML.
 * The body stays within `COMMENT_MAX_CHARS`, as GitHub refuses a longer one. The marker, the
 * banner, the sentence, the compared line, the boxes, every group's title and count, the lines
 * after the dangers and the lines below the rule always stay, a long list of schemas wrapped,
 * never cut. The items fill what room is left, in the order they are listed, so the dangers are
 * cut last; a group that is cut ends with `- and N more, see the review record`, and every group
 * after it shows its title and that line only. What room is left after them goes to the tables not
 * compared, then the references; a list that is cut ends with `- and N more, see the review
 * record` (`- and N more references, …` for the references).
 *
 * @param record - The review record. Its `bflooVersion` decides the ref the images are read at.
 * @param accepting - What is told of the project's accepted dangers beyond the record, see
 * {@link Accepting}; its file is a path from the repository's root, which a project in a
 * subfolder has (`apps/api/bfloo/accepted-dangers.yaml`).
 * @param notes - What the run adds beyond the record (as of 2026-11-25): where the PostgreSQL
 * major came from, said in parentheses after the version, and the image the config gave, said
 * after it ({@link FooterNotes}, of which the comment takes `source`, `image` and `imageNotUsed`,
 * the last as a note line of its own after the scope lines, as of 2026-11-28; the other lines
 * after the footer are the terminal's alone); left out: none.
 * @param compared - The names of the pull request's branches and the repository's address, which
 * the compared line shows and links ({@link ComparedNames}); left out: the two commits, as text.
 * @returns The comment's Markdown, ending with a newline.
 */
export function commentOf(
  record: ReviewRecord,
  accepting: Accepting = NO_ACCEPTING,
  notes: FooterNotes = {},
  compared: ComparedNames = {}
): string {
  // 1. The top of the comment: the marker, the banner, the verdict, what was compared and the
  // warning boxes
  const version = record.bflooVersion;
  const boxes = warningBoxes(record);
  const head = [
    COMMENT_MARKER,
    bannerMarkdown(commentVerdict(record), version),
    '',
    verdictMarkdown(record, accepting.file),
    '',
    comparedMarkdown(record, compared, version),
    '',
    ...(boxes.length === 0 ? [] : [...boxes, ''])
  ];

  // 2. What stays below a rule, as it was before: the schemas and the scope lines
  const schemas = schemasMarkdown(record.schemas);
  const lower = [
    COMMENT_RULE,
    '',
    ...(schemas.length === 0 ? [] : [...schemas, '']),
    ...scopeLines(record, notes),
    ''
  ];

  // 3. The groups, in the room the top, the rule's part and the two blocks to come leave
  const added = record.references.filter((reference) => reference.added === true);
  const blocks = [added.length > 0, record.leftOut.length > 0].filter(Boolean).length;
  const groups = commentItems(record, accepting);
  const dangers = groups.find((entry) => entry.group === 'danger')?.items ?? [];
  const lines = [
    ...head,
    ...groupLines(
      groups,
      version,
      roomLeft([...head, ...lower], blocks),
      afterDangersLines(record, accepting, dangers)
    ),
    ...lower
  ];

  // 4. What the snapshots left out, collapsed, as many as the room holds, with the references'
  // room kept back
  const leftOutLines: string[] = [];
  if (record.leftOut.length > 0) {
    const out = record.leftOut.map((item) =>
      wrappedMarkdown(`- ${leftOutSentence(item)}`, COMMENT_WRAP_WIDTH, COMMENT_CONTINUATION).join(
        '\n'
      )
    );
    const shown = fitted(out, roomLeft(lines, added.length > 0 ? 2 : 1));
    leftOutLines.push(
      ...details(`Tables not compared (${record.leftOut.length})`, [
        LEFT_OUT_INTRO,
        '',
        ...shown,
        ''
      ])
    );
  }

  // 5. The references not checked (as of 2026-11-28): the ones the change adds, collapsed, as many
  // as the room left by the block below holds and the rest counted, under the heading the
  // terminal's footer has; with none added, the heading alone, in italic
  const unchanged = record.references.length - added.length;
  const referencesWords = plain(reviewReferencesWords(added.length, unchanged));
  const referencesLines: string[] = [];
  if (added.length > 0) {
    const shown = fitted(
      referenceItems(added),
      roomLeft([...lines, ...leftOutLines], 1),
      moreReferencesLine
    );
    referencesLines.push(...details(referencesWords, [...shown, '']));
  } else if (unchanged > 0) {
    referencesLines.push(`_${referencesWords}_`, '');
  }

  // 6. The blocks in the order they are read: the references, then what was left out
  return `${[...lines, ...referencesLines, ...leftOutLines].join('\n').trimEnd()}\n`;
}
