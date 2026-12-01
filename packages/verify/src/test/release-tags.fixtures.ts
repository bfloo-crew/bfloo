// Test only: the one table of texts, each marked a release tag or not, which
// release-tag.integration.spec.ts holds the three readers of a release's version to:
// release-tag.ts, the build script's version check and the install script's `valid_tag`

/** One text and whether it is a release tag. */
export interface TagRow {
  /** What the row shows in a test's title. */
  what: string;
  /** The text, whole, as a workflow or a person would give it. */
  text: string;
  /** Whether it is a release tag. */
  isTag: boolean;
}

/**
 * Every text the three readers are tried with: the shapes a tag has, and the nearest texts that
 * are not one (a number with a leading zero, a candidate numbered 0, a suffix, a space or a second
 * line).
 */
export const TAG_ROWS: readonly TagRow[] = [
  { what: 'the first release', text: 'v0.1.0', isTag: true },
  { what: 'three one-digit numbers', text: 'v1.2.3', isTag: true },
  { what: 'numbers of two digits', text: 'v10.20.30', isTag: true },
  { what: 'a release candidate', text: 'v1.2.3-rc.1', isTag: true },
  { what: 'a release candidate numbered 12', text: 'v1.2.3-rc.12', isTag: true },
  { what: 'the empty text', text: '', isTag: false },
  { what: 'no v', text: '1.2.3', isTag: false },
  { what: 'a capital V', text: 'V1.2.3', isTag: false },
  { what: 'two numbers', text: 'v1.2', isTag: false },
  { what: 'four numbers', text: 'v1.2.3.4', isTag: false },
  { what: 'a leading zero in the major number', text: 'v01.2.3', isTag: false },
  { what: 'a leading zero in the minor number', text: 'v1.02.3', isTag: false },
  { what: 'a leading zero in the patch number', text: 'v1.2.03', isTag: false },
  { what: 'a release candidate numbered 0', text: 'v1.2.3-rc.0', isTag: false },
  { what: 'a release candidate with a leading zero', text: 'v1.2.3-rc.01', isTag: false },
  { what: 'a release candidate with no number', text: 'v1.2.3-rc', isTag: false },
  { what: 'a pre-release name that is not rc', text: 'v1.2.3-beta.1', isTag: false },
  { what: 'build metadata', text: 'v1.2.3+build', isTag: false },
  { what: 'a space after it', text: 'v1.2.3 ', isTag: false },
  { what: 'a second line', text: 'v1.2.3\nv1.2.4', isTag: false },
  { what: 'a newline after it', text: 'v1.2.3\n', isTag: false }
];
