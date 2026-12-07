// `releaseRef`: the git ref a version reads the repository's files at, the one rule the manual's
// links and the comment's images share

import { DEV_REF, DEV_VERSION_SUFFIX } from './constants.ts';

/**
 * The ref of the repository a version of the CLI reads its files at (the manual's pages, the
 * comment's images): the repository's main branch for a development build, `0.0.0-dev` or any
 * version ending in exactly `-dev`, and the release's tag, `v<version>`, for any other (a
 * candidate, `0.2.0-rc.1`, included).
 *
 * Why the tag: a release's tag is fixed, so a link an old CLI wrote never changes when the files
 * do, and it opens what that CLI shipped with.
 *
 * @param version - The CLI's version, `VERSION` of `version/version.ts`, or a record's
 * `bflooVersion`.
 * @returns `main`, or `v` and the version.
 */
export function releaseRef(version: string): string {
  // 1. A development build has no tag: main
  if (version.endsWith(DEV_VERSION_SUFFIX)) return DEV_REF;

  // 2. A release is read at its tag
  return `v${version}`;
}
