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
  /** Shows a name, a type or a label as written. */
  text: (text: string) => string;
  /**
   * Shows a text as PostgreSQL prints it, whole: a default's and a generation expression's (a
   * column's, and the ones a finding names), a changed definition's, and an identity's and a
   * collation's, which `fieldWords` shows beside them. The terminal's tree shows it on one line
   * (`lib/sql-on-one-line.ts`), the comment in a code span with each line break written out.
   */
  printed: (text: string) => string;
  /**
   * Shows a constraint's or index's definition, or a partition's bounds, cut to a length; the
   * terminal's tree puts it on one line first.
   */
  definition: (text: string) => string;
}

/** The marks of the comment and of a finding's `sentence`: every name in a Markdown code span. */
export const CODE_MARKS: Marks = {
  table: tableCode,
  text: inlineCode,
  printed: inlineCode,
  definition: shownDefinition
};
