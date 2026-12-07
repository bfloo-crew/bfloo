// `manualFolder` and `manualPage`: the address of the user manual, and of a page of it, at the ref
// of a version, the only place a link to the manual is made

import { releaseRef } from '../version/release-ref.ts';
import { BLOB_ADDRESS, MANUAL_PATH } from './constants.ts';

/**
 * The folder of the manual on GitHub, with its closing slash, as it is at the ref of a version: the
 * release's tag, or `main` for a development build (`releaseRef`).
 *
 * @param version - The version whose manual it is: the build's `VERSION`, or the `bflooVersion` of
 * a record the link is written for.
 * @returns The address, such as `.../blob/v0.1.0/manual/cli/`.
 */
export function manualFolder(version: string): string {
  return `${BLOB_ADDRESS}/${releaseRef(version)}/${MANUAL_PATH}/`;
}

/**
 * The address of a page of the manual on GitHub, as it is at the ref of a version: the page in
 * {@link manualFolder}, and the heading to open at when one is given.
 *
 * @param version - The version whose manual it is: the build's `VERSION`, or the `bflooVersion` of
 * a record the link is written for.
 * @param page - The page's file name, a value of `MANUAL_PAGES` or a command's `<name>.md`.
 * @param anchor - A heading of the page to open at; left out: the page's top.
 * @returns The address, such as `.../blob/v0.1.0/manual/cli/findings.md#column-dropped`.
 */
export function manualPage(version: string, page: string, anchor?: string): string {
  // 1. The page in the folder at the version's ref
  const address = `${manualFolder(version)}${page}`;

  // 2. The anchor, when one is asked for
  return anchor === undefined ? address : `${address}#${anchor}`;
}
