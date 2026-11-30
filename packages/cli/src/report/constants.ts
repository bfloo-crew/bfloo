// The settings the texts of `bfloo review` and `bfloo gate` share: how many findings and left-out
// tables they list, the order severities are told in, and how the pull request comment is marked,
// sized and wrapped, and the images it shows

import type { FindingSeverity } from '../findings/types.ts';
import type { MarkName } from '../output/types.ts';
import { PART_INDENT } from './assemble.ts';
import type { CommentImage } from './types.ts';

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

/**
 * The repository's raw address on GitHub (as of 2026-11-30), before the ref the comment's images
 * are read at.
 */
export const COMMENT_IMAGES_ROOT = 'https://raw.githubusercontent.com/Bfloo-App/bfloo';

/** The folder of the repository, from its root, that holds the comment's image files. */
export const COMMENT_IMAGES_FOLDER = 'assets/comment';

/**
 * The ref the comment's images are read at for a development build, which has no release tag:
 * the repository's main branch.
 */
export const COMMENT_IMAGES_DEV_REF = 'main';

/**
 * The suffix of a development build's version (`0.0.0-dev`), which reads its images from
 * `COMMENT_IMAGES_DEV_REF`. Only a version that ends in exactly this counts: `0.1.0-dev.1` or
 * `0.1.0-develop` is read at its own tag.
 */
export const DEV_VERSION_SUFFIX = '-dev';

/**
 * Every image of the pull request comment, with the size and the alternative text the comment
 * writes it with (as of 2026-11-30). A banner is two files, a wide one (720 by 48) and a narrow
 * one (280 by 48) for a narrow window; a group's title has an icon (19 by 22) with its group's
 * name, and a small icon (14 by 16) its meaning and a colon. `packages/verify` holds the files in
 * `assets/comment/` to this table, in both directions and in size. Its file names are literal
 * types, so `commentImageUrl` takes only a file of this table.
 */
export const COMMENT_IMAGES = [
  { file: 'banner-passed.svg', width: 720, height: 48, alt: 'bfloo review passed' },
  { file: 'banner-passed-narrow.svg', width: 280, height: 48, alt: 'bfloo review passed' },
  {
    file: 'banner-accepted.svg',
    width: 720,
    height: 48,
    alt: 'bfloo review passed with dangers accepted'
  },
  {
    file: 'banner-accepted-narrow.svg',
    width: 280,
    height: 48,
    alt: 'bfloo review passed with dangers accepted'
  },
  { file: 'banner-failed.svg', width: 720, height: 48, alt: 'bfloo review failed' },
  { file: 'banner-failed-narrow.svg', width: 280, height: 48, alt: 'bfloo review failed' },
  { file: 'banner-not-run.svg', width: 720, height: 48, alt: 'bfloo review could not run' },
  {
    file: 'banner-not-run-narrow.svg',
    width: 280,
    height: 48,
    alt: 'bfloo review could not run'
  },
  { file: 'danger-title.svg', width: 19, height: 22, alt: 'Danger' },
  { file: 'warning-title.svg', width: 19, height: 22, alt: 'Warning' },
  { file: 'note-title.svg', width: 19, height: 22, alt: 'Note' },
  { file: 'removed-title.svg', width: 19, height: 22, alt: 'Removed' },
  { file: 'changed-title.svg', width: 19, height: 22, alt: 'Changed' },
  { file: 'added-title.svg', width: 19, height: 22, alt: 'Added' },
  { file: 'danger.svg', width: 14, height: 16, alt: 'Danger:' },
  { file: 'warning.svg', width: 14, height: 16, alt: 'Warning:' },
  { file: 'note.svg', width: 14, height: 16, alt: 'Note:' },
  { file: 'removed.svg', width: 14, height: 16, alt: 'Removed:' },
  { file: 'changed.svg', width: 14, height: 16, alt: 'Changed:' },
  { file: 'added.svg', width: 14, height: 16, alt: 'Added:' },
  { file: 'compared.svg', width: 14, height: 16, alt: 'Compared:' }
] as const satisfies readonly CommentImage[];
