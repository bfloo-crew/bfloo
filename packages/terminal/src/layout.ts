// The layout marks that carry something: made by a function, not a constant like `HANG`

import type { LayoutMark } from './types.ts';

/**
 * A mark that gives a line's continuation lines something to start with, so a tree's branch goes on
 * where its text wraps: each continuation line starts with the prefix, shown dim where the stream is
 * in colour, then spaces up to the line's hang (`HANG`, or else the column its text starts at).
 * Without this mark, a continuation line is only spaces.
 *
 * @param prefix - What each continuation line starts with, such as `│  `; one line.
 * @returns The mark, to put anywhere in the line.
 */
export function continuation(prefix: string): LayoutMark {
  return { layout: 'continue', prefix };
}
