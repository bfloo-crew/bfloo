// Which way a report looks: from what to what a change goes, or which two things differ, each
// named with its commit when it has one

import { RIGHT } from '@bfloo/terminal';
import { asName } from '@bfloo/words';

import { CHANGE_ARROW, DRIFT_SIGN, MATCH_WORD } from './constants.ts';
import { asDim } from './spans.ts';
import type { Line, Span } from './types.ts';

/** One end of a direction: a name, such as a branch or an environment, and the commit it is at. */
export interface Place {
  /** The name, shown bold and never broken. */
  name: string;
  /** The commit, short, shown dim after the name; left out: none. */
  commit?: string;
}

/** What {@link directionLines} draws. */
export interface Direction {
  /** Where it starts, or the first of the two that differ. */
  from: Place;
  /** Where it ends, or the second of the two that differ. */
  to: Place;
  /**
   * `change`: `from ──▶ to`; `drift`: `from ≠ to`, two that should be the same and are not;
   * `match`: `from matches to`, two that should be the same and are.
   */
  kind: 'change' | 'drift' | 'match';
  /** A line of explanation under it, dim, such as where the base branched off; left out: none. */
  note?: string;
  /** What goes at the line's right edge, such as its counts; left out: nothing. */
  right?: Line;
}

// A place as spans: its name, and its commit after a space
function placeSpans({ name, commit }: Place): Span[] {
  return commit === undefined ? [asName(name)] : [asName(name), ' ', asDim(commit)];
}

/**
 * The direction of a report: `main 6d062a8 ──▶ drop-nickname 751f309` for a change, `production ≠
 * main ea37cc3` for drift, `production matches main ea37cc3` for two that agree, the names bold
 * and the commits dim, then the note under it, dim, when there is one. What is given for `right`
 * goes to the right edge on a terminal, and after two spaces in a pipe or where the line has no
 * room (`RIGHT`).
 *
 * @param direction - What to draw.
 * @returns One line, or two with a note.
 */
export function directionLines({ from, to, kind, note, right }: Direction): Line[] {
  const joint = { change: CHANGE_ARROW, drift: DRIFT_SIGN, match: MATCH_WORD }[kind];
  const first: Line = [
    ...placeSpans(from),
    ` ${joint} `,
    ...placeSpans(to),
    ...(right === undefined ? [] : [RIGHT, ...right])
  ];
  return note === undefined ? [first] : [first, [asDim(note)]];
}
