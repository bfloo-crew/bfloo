// The settings of `bfloo review`: how many findings (or changes, when there are none) the text
// shows. The rest it shares with
// `bfloo gate` is in `pipeline/constants.ts`, and the left-out tables' count in
// `review/constants.ts`

/**
 * The most findings, or changes when there are no findings, the text lists; the rest are counted,
 * and all are in the record.
 */
export const SHOWN_FINDINGS = 20;
