// What a release's tag is: `v<MAJOR>.<MINOR>.<PATCH>`, or the same with `-rc.<N>` for a release
// candidate, read from the text the release workflow was given. The reading is pure;
// release-notes-write.ts is the entry that uses it. The build script's version check holds the
// same shape (without the `v`); install.sh's `valid_tag` is looser, taking a leading zero and
// `-rc.0` too, since it only has to accept what a release made (as of 2026-11-30)

// A release tag: three numbers without a leading zero (`0` itself is fine), then, for a release
// candidate, `-rc.` and a number from 1. No `m` flag: `$` is the end of the text, never a line's
// end, and `\d` is an ASCII digit alone
const RELEASE_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/;

/**
 * A release tag, read.
 */
export type ReleaseTag = {
  /** The tag as given, `v0.2.0-rc.1`. */
  tag: string;
  /** The version the binary prints: the tag without its `v`, `0.2.0-rc.1`. */
  version: string;
  /** The version the release is of, without a candidate's suffix: `0.2.0`. */
  base: string;
  /** The release candidate's number, `1` for `v0.2.0-rc.1`; `null` for a final release. */
  candidate: number | null;
};

/**
 * Reads a release tag from the text a workflow was given.
 *
 * @param text - The text, whole: a tag with a second line, a space or anything else around it is
 *   not one.
 * @returns The tag, read, as `{ tag }`; or `{ problem }`, one sentence that echoes the text
 *   between single quotes (a control character in it shown as an escape, so the sentence stays
 *   one line) and says what a tag looks like.
 */
export function parseReleaseTag(text: string): { tag: ReleaseTag } | { problem: string } {
  // 1. The text must be a tag, whole
  const match = RELEASE_TAG.exec(text);
  // A candidate's number too large to hold exactly would be said wrong in the notes: refused
  if (!match || !Number.isSafeInteger(Number(match[4] ?? 0))) {
    // The text as one line: JSON's escapes for its control characters, without its outer quotes
    const echoed = JSON.stringify(text).slice(1, -1);
    return {
      problem:
        `'${echoed}' is no release tag: a tag is v<MAJOR>.<MINOR>.<PATCH>, ` +
        'or v<MAJOR>.<MINOR>.<PATCH>-rc.<N> for a release candidate, as in v0.2.0 or v0.2.0-rc.1'
    };
  }

  // 2. Its parts: the three numbers make the base, the candidate's number is there or not
  const [, major, minor, patch, candidate] = match;
  return {
    tag: {
      tag: text,
      version: text.slice(1),
      base: `${major}.${minor}.${patch}`,
      candidate: candidate === undefined ? null : Number(candidate)
    }
  };
}
