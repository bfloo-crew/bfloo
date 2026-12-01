// `commentImageUrl`: the address an image of the pull request comment is read from, at the tag of
// the CLI's own release, or on main for a development build

import {
  COMMENT_IMAGES,
  COMMENT_IMAGES_DEV_REF,
  COMMENT_IMAGES_FOLDER,
  COMMENT_IMAGES_ROOT,
  DEV_VERSION_SUFFIX
} from './constants.ts';

/**
 * The address of one image of the comment (a `file` of `COMMENT_IMAGES`): GitHub's raw address of
 * the file in `assets/comment/` at the tag of the CLI's own release, `v<version>`, for a released
 * CLI (a candidate, `0.2.0-rc.1`, included), and on `main` for a development build, `0.0.0-dev`
 * or any version ending in `-dev`.
 *
 * Why the tag: a release's tag is fixed, so a comment an old CLI wrote never changes when the
 * images do, and the images it shows are the ones that CLI shipped with.
 *
 * @param file - The image's file name, one of those `COMMENT_IMAGES` has.
 * @param version - The CLI's version, `VERSION` of `program/version.ts`.
 * @returns The address to put in the comment's `src`.
 */
export function commentImageUrl(
  file: (typeof COMMENT_IMAGES)[number]['file'],
  version: string
): string {
  // 1. The ref: main for a development build, else the release's tag
  const ref = version.endsWith(DEV_VERSION_SUFFIX) ? COMMENT_IMAGES_DEV_REF : `v${version}`;

  // 2. The file's raw address at that ref
  return `${COMMENT_IMAGES_ROOT}/${ref}/${COMMENT_IMAGES_FOLDER}/${file}`;
}
