// The settings of the small helpers in lib/utils: what each takes as given, named here so none is a
// bare number inside a function

/**
 * The most letters `nearest` lets a mistyped word differ by from a known one: added, removed or
 * changed. Two catches a slip of the fingers (`adress`, `mian`) and leaves an unrelated word
 * alone.
 */
export const MOST_EDITS = 2;
