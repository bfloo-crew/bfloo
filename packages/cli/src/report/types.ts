// The shapes the report area shares: one image of the pull request comment, the verdict a banner
// shows, the groups the comment's items are listed in and the lists a comment too long is cut of

import type { COMMENT_IMAGES } from './constants.ts';

/**
 * The verdict a banner of the pull request comment shows (as of 2026-11-30): `passed`, `accepted`
 * (a pass that let dangers through), `failed`, and `not-run` (a review that could not be made,
 * which `notRunComment` says: no record has this verdict, so `commentVerdict` never gives it).
 */
export type CommentVerdict = 'passed' | 'accepted' | 'failed' | 'not-run';

/**
 * A group of the comment's items (as of 2026-11-30), in the order the comment lists them: the
 * three severities of what a finding judges, then the plain changes no finding judges, by what
 * they do (`removed`, `changed`, `added`).
 */
export type CommentGroup = 'danger' | 'warning' | 'note' | 'removed' | 'changed' | 'added';

/**
 * A list of the pull request comment that is cut when the comment is too long for GitHub (as of
 * 2026-11-30): the Equivalent SQL (`sql`), the references' list (`references`), the schemas and the
 * tables not compared in "What was checked" (`schemas`, `tables`), the items of a group (the
 * group's name), and the entries to copy (`entries`). `COMMENT_CUT_ORDER` says the order.
 */
export type CommentCut = 'sql' | 'references' | 'schemas' | 'tables' | CommentGroup | 'entries';

/**
 * How many of each cut list of the comment is shown (as of 2026-11-30): the first items of the
 * list. A list the object does not name shows all its items.
 */
export type CommentShown = Partial<Record<CommentCut, number>>;

/**
 * A file of `COMMENT_IMAGES`, by its literal name (as of 2026-11-30): what `commentImageUrl` takes,
 * so an image the table lacks does not compile.
 */
export type CommentImageFile = (typeof COMMENT_IMAGES)[number]['file'];

/** One image the pull request comment shows, as the comment writes it. */
export interface CommentImage {
  /** The file's name in `assets/comment/` at the repository's root, `banner-passed.svg`. */
  file: string;
  /** The width the comment gives the image, in pixels; the file's own `width` and `viewBox`. */
  width: number;
  /** The height the comment gives the image, in pixels; the file's own `height` and `viewBox`. */
  height: number;
  /** The `<title>` of the file, what the image calls itself to a reader who opens the file. */
  title: string;
  /**
   * The alternative text the comment gives the image, what a reader sees where it can't load:
   * the verdict in words for a banner, and empty for an icon, which stands before words that say
   * the same.
   */
  alt: string;
}
