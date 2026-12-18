// The guards that tell the kinds of question apart, each by a required tag of its own type (as of
// 2026-12-12): `counted` for a column's values, a key's duplicates, a check's rows, a foreign
// key's orphans and an enum label's rows (as of 2026-12-18), `dropped` for a table that is dropped
// and one that is not, which both count every row. Never by whether a field is there

import type {
  CheckQuestion,
  DroppedTableQuestion,
  DropQuestion,
  ForeignKeyQuestion,
  LabelQuestion,
  ReadyQuestion,
  ReferringQuestion,
  RowQuestion
} from './types.ts';

/**
 * Whether a question is about an enum label the change removes (as of 2026-12-18): told by its tag,
 * `counted` is `label`. It is the one question with no table of its own.
 *
 * @param question - Any question.
 * @returns `true` for a `LabelQuestion`; narrows the question to it, and else to a `TableQuestion`.
 */
export function isLabelQuestion(question: RowQuestion): question is LabelQuestion {
  return question.counted === 'label';
}

/**
 * Whether a question is about a check the change adds, validates, enforces or replaces (as of
 * 2026-12-12): told by its tag, `counted` is `failing_check`.
 *
 * @typeParam Q - The kind of question given, as made or ready to be counted.
 * @param question - Any question.
 * @returns `true` for a `CheckQuestion`; narrows the question to it.
 */
export function isCheckQuestion<Q extends RowQuestion | ReadyQuestion>(
  question: Q
): question is Q & CheckQuestion {
  return question.counted === 'failing_check';
}

/**
 * Whether a question is about a foreign key the change adds, validates, enforces or replaces (as
 * of 2026-12-12): told by its tag, `counted` is `orphan`.
 *
 * @typeParam Q - The kind of question given, as made or ready to be counted.
 * @param question - Any question.
 * @returns `true` for a `ForeignKeyQuestion`; narrows the question to it.
 */
export function isForeignKeyQuestion<Q extends RowQuestion | ReadyQuestion>(
  question: Q
): question is Q & ForeignKeyQuestion {
  return question.counted === 'orphan';
}

/**
 * Whether a question is one the target is asked what its prints refer to (as of 2026-12-12): about
 * a unique key's duplicates, about a check or about a foreign key (its equality operators), which
 * may be `unasked` with a reason found before anything connects. Told by its tag.
 *
 * @typeParam Q - The kind of question given, as made or ready to be counted.
 * @param question - Any question.
 * @returns `true` for a `DuplicateQuestion`, a `CheckQuestion` or a `ForeignKeyQuestion`; narrows
 * the question to it.
 */
export function isReferringQuestion<Q extends RowQuestion | ReadyQuestion>(
  question: Q
): question is Q & ReferringQuestion {
  return (
    question.counted === 'duplicate' ||
    question.counted === 'failing_check' ||
    question.counted === 'orphan'
  );
}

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
