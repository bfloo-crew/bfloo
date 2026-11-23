// How the words of a finding, and of a change, mark what a team wrote: in a code span for the
// record's sentence and the comment. The terminal's tree shows it as plain text instead
// (`report/plain-marks.ts`, as of 2026-11-23)

import type { TableName } from '../diff/types.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';
import { shownDefinition } from './shown-definition.ts';

/** How the words of a finding or a change show what a team wrote. */
export interface Marks {
  /** Shows a table (or an enum type): `` `users` `` or `users`. */
  table: (table: TableName) => string;
  /** Shows a name, a type, a default or a label as written. */
  text: (text: string) => string;
  /** Shows a constraint's or index's definition, or a partition's bounds, cut to a length. */
  definition: (text: string) => string;
}

/** The marks of the comment and of a finding's `sentence`: every name in a Markdown code span. */
export const CODE_MARKS: Marks = {
  table: tableCode,
  text: inlineCode,
  definition: shownDefinition
};
