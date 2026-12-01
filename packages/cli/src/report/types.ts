// The shapes the report area shares: one image of the pull request comment, the verdict a banner
// shows and the groups the comment's items are listed in

import type { COMMENT_IMAGES } from './constants.ts';

/**
 * The verdict a banner of the pull request comment shows (as of 2026-11-30): `passed`, `accepted`
 * (a pass that let dangers through), `failed`, and `not-run` (a review that could not be made,
 * which no comment of a review says yet).
 */
export type CommentVerdict = 'passed' | 'accepted' | 'failed' | 'not-run';

/**
 * A group of the comment's items (as of 2026-11-30), in the order the comment lists them: the
 * three severities of what a finding judges, then the plain changes no finding judges, by what
 * they do (`removed`, `changed`, `added`).
 */
export type CommentGroup = 'danger' | 'warning' | 'note' | 'removed' | 'changed' | 'added';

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
  /** The alternative text the comment gives the image, what a reader sees where it can't load. */
  alt: string;
}
