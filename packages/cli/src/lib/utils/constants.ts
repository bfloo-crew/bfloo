// The settings of the small helpers in lib/utils: what each takes as given, named here so none is a
// bare number inside a function

/**
 * The most edits `nearest` lets a mistyped word be from a known one: a letter added, removed or
 * changed, or two neighbours swapped. Two catches a slip of the fingers (`adress`, `mian`) and
 * leaves an unrelated word alone.
 */
export const MOST_EDITS = 2;
