// The guards that tell the kinds of question apart, each by a required tag of its own type (as of
// 2026-12-12): `counted` for a column's values, `dropped` for a table that is dropped and one that
// is not, which both count every row. Never by whether a field is there

import type { DroppedTableQuestion, DropQuestion, ReadyQuestion, RowQuestion } from './types.ts';

/**
 * Whether a question is about the table a change drops (`table-dropped`, as of 2026-12-12): told by
 * its tag, `dropped`, never by a field that happens to be there.
 *
 * @typeParam Q - The kind of question given, as made or ready to be counted.
 * @param question - Any question.
 * @returns `true` for a `DroppedTableQuestion`; narrows the question to it.
 */
export function isDroppedTable<Q extends RowQuestion | ReadyQuestion>(
  question: Q
): question is Q & DroppedTableQuestion {
  const asked: RowQuestion | ReadyQuestion = question;
  return asked.counted === 'all' && asked.dropped;
}

/**
 * Whether a question is about what a drop loses (as of 2026-12-12), of a column
 * (`counted: 'value'`) or of a table (`isDroppedTable`): the questions that name the partitions
 * the change leaves out of the count (`detached`) and, once ready, how their table is read.
 *
 * @typeParam Q - The kind of question given, as made or ready to be counted.
 * @param question - Any question.
 * @returns `true` for a `DropQuestion`; narrows the question to it.
 */
export function isDropQuestion<Q extends RowQuestion | ReadyQuestion>(
  question: Q
): question is Q & DropQuestion {
  return question.counted === 'value' || isDroppedTable(question);
}
