// The shapes the report area shares: one image of the pull request comment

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
