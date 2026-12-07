// `commentImageUrl`: the address an image of the pull request comment is read from, at the tag of
// the release that made the record, or on main when a development build made it

import { releaseRef } from '../version/release-ref.ts';
import { COMMENT_IMAGES, COMMENT_IMAGES_FOLDER, COMMENT_IMAGES_ROOT } from './constants.ts';

/**
 * The address of one image of the comment (a `file` of `COMMENT_IMAGES`): GitHub's raw address of
 * the file in `assets/comment/` at the tag of the release that made the record, `v<version>` (a
 * candidate, `0.2.0-rc.1`, included), and on `main` when a development build made it, `0.0.0-dev`
 * or any version ending in `-dev` (`releaseRef`).
 *
 * Why the tag: a release's tag is fixed, so a comment a release wrote never changes when the images
 * do, and the images it shows are the ones that release shipped with.
 *
 * @param file - The image's file name, one of those `COMMENT_IMAGES` has.
 * @param version - The version of bfloo that made the record (`ReviewRecord.bflooVersion`), or,
 * for the comment of a review that could not run, which has no record, the build's own.
 * @returns The address to put in the comment's `src`.
 */
export function commentImageUrl(
  file: (typeof COMMENT_IMAGES)[number]['file'],
  version: string
): string {
  return `${COMMENT_IMAGES_ROOT}/${releaseRef(version)}/${COMMENT_IMAGES_FOLDER}/${file}`;
}
