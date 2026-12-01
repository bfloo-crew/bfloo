// The pictures of the pull request comment as HTML, written from the table of its images
// (`COMMENT_IMAGES`) and the address of each (`commentImageUrl`): a verdict's banner, in two sizes
// for two widths of window, and the small icons that stand before a line of text

import { commentImageUrl } from './comment-image-url.ts';
import { BANNER_NARROW_MEDIA, COMMENT_BANNERS, COMMENT_IMAGES } from './constants.ts';
import type { CommentImage, CommentImageFile, CommentVerdict } from './types.ts';

// An image of the table by its file: a file `CommentImageFile` names is always in the table, so a
// miss is a bug in the table
function imageOf(file: CommentImageFile): CommentImage {
  const image = COMMENT_IMAGES.find((candidate) => candidate.file === file);
  if (image === undefined) throw new Error(`${file} is not an image of COMMENT_IMAGES`);
  return image;
}

/**
 * Writes a verdict's banner as the one `<picture>` GitHub draws: the narrow file for a window up to
 * `BANNER_NARROW_MEDIA`, the wide one otherwise, each with its own width and height, and the wide
 * one's alternative text, which is the verdict in words for where no image loads.
 *
 * @param verdict - The verdict the banner shows.
 * @param version - The CLI's version, which decides the ref the images are read at
 * (`commentImageUrl`).
 * @returns The HTML, on one line.
 */
export function bannerMarkdown(verdict: CommentVerdict, version: string): string {
  const files = COMMENT_BANNERS[verdict];
  const wide = imageOf(files.wide);
  const narrow = imageOf(files.narrow);
  return `<picture><source media="${BANNER_NARROW_MEDIA}" srcset="${commentImageUrl(files.narrow, version)}" width="${narrow.width}" height="${narrow.height}"><img src="${commentImageUrl(files.wide, version)}" width="${wide.width}" height="${wide.height}" alt="${wide.alt}"></picture>`;
}

/**
 * Writes one of the comment's small images as the `<picture>` that stands in a line of text,
 * centred on it, with the alternative text the table gives it (empty for every icon: the words
 * beside it say the same, so a reader without images reads them once).
 *
 * @param file - The image's file, one of those `COMMENT_IMAGES` has.
 * @param version - The CLI's version, which decides the ref the image is read at
 * (`commentImageUrl`).
 * @returns The HTML, on one line.
 */
export function iconMarkdown(file: CommentImageFile, version: string): string {
  const { width, height, alt } = imageOf(file);
  return `<picture><img src="${commentImageUrl(file, version)}" width="${width}" height="${height}" align="absmiddle" alt="${alt}"></picture>`;
}
