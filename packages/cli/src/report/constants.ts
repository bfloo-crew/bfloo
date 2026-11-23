// The settings the texts of `bfloo review` and `bfloo gate` share: how many findings and left-out
// tables they list, the order severities are told in, and how the pull request comment is marked,
// sized and wrapped

import type { FindingSeverity } from '../findings/types.ts';
import type { MarkName } from '../output/types.ts';
import { PART_INDENT } from './assemble.ts';

/**
 * The first line of the pull request comment, an HTML comment GitHub does not show. A later run
 * finds the comment by it and edits that one instead of adding another.
 */
export const COMMENT_MARKER = '<!-- bfloo:review -->';

/**
 * The most characters the comment's body may hold. GitHub refuses a comment body over 65,536
 * characters, so the comment stops listing findings and changes here and says how many more there
 * are; the rest of the room is slack for what is counted by hand (as of 2026-11-12).
 */
export const COMMENT_MAX_CHARS = 60000;

/**
 * The characters kept back for each collapsed block (its tags, summary and intro line), so a list
 * cut to the budget still has room for the block around it.
 */
export const BLOCK_RESERVE_CHARS = 250;

/**
 * The most left-out tables the terminal text of `review` and of `gate` lists, the same cut for
 * both though each words its lines its own way; the rest are counted, and all are in the record.
 */
export const SHOWN_LEFT_OUT = 20;

/** The severities from the gravest to the lightest: the order the comment tells findings in. */
export const SEVERITIES: FindingSeverity[] = ['danger', 'warning', 'note'];

/**
 * The most findings, or changes when there are no findings, a text lists; the rest are counted,
 * and all are in the record.
 */
export const SHOWN_FINDINGS = 20;

/**
 * The option of `bfloo gate` that accepts the dangers the project's file does not (as of
 * 2026-11-23): what a row says a danger was accepted by, and the verdict, as a key.
 */
export const ACCEPT_DANGER_FLAG = '--accept-danger';

/**
 * The narrowest a rule is drawn above and below the entries to paste (as of 2026-11-24): a rule is
 * as wide as the widest line of the block, and never narrower than this, so a short entry still
 * has a rule that reads as one.
 */
export const RULE_MIN_WIDTH = 30;

/** What a rule above and below the entries to paste is drawn with, repeated. */
export const RULE_CHARACTER = '─';

/**
 * The spaces an entry sits in under `dangers:` in the file (as of 2026-11-24): the pull request
 * comment's fence keeps them, and the terminal's block gets the same from the report's margin.
 */
export const ENTRY_INDENT = ' '.repeat(PART_INDENT);

/**
 * The mark of each meaning in the pull request comment (as of 2026-11-22): emoji, which GitHub
 * draws in colour, where the terminal's `OUTPUT_MARKS` are one coloured glyph each. A danger is
 * `❌`, a warning `⚠️`, a note `ℹ️`, fine `✅`, not applicable `➖`.
 */
export const COMMENT_MARKS: Record<MarkName, string> = {
  fail: '❌',
  warn: '⚠️',
  note: 'ℹ️',
  ok: '✅',
  skip: '➖'
};

/**
 * The width a line of the comment's Markdown source is wrapped at: a longer bullet continues on
 * the next line (`wrappedMarkdown`). GitHub joins the lines again when it draws the comment, so
 * this is for a person reading the source, in the job summary's raw view or an editor.
 */
export const COMMENT_WRAP_WIDTH = 100;

/** What a wrapped line of a list item in the comment starts with: two spaces, under the text. */
export const COMMENT_CONTINUATION = '  ';
