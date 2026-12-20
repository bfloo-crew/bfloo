// The count of a question over its leaves, summed (as of 2026-12-12): the questions of NULLs and of
// every row on a table with a foreign partition or child (as of 2026-12-11), and what the drop of a
// partitioned table loses, each read table by table, `FROM ONLY`, with the numbers added as the
// scans give them, and a check on such a table the same (as of 2026-12-12). Which leaves a
// question has and may be read, and the answer the sum comes to. What reads them is `count.ts`

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import type { TableName } from '../diff/types.ts';
import type { NotCountedReason } from '../review/types.ts';
import { type Answer, notANumber, numbersOf } from './answer.ts';
import { countedRows } from './finding-rows.ts';
import { type Leaf, readLeaves } from './leaves.ts';
import { ANSWER_NOT_UNDERSTOOD, type NotCounted, type Unanswered } from './not-counted.ts';
import { isCheckQuestion, isDropQuestion } from './question-guards.ts';
import { nameOfTable } from './table-name.ts';
import type { LeafQuestion, RowQuestion } from './types.ts';

/**
 * A question that is counted leaf by leaf and may be scanned: the question, its table's estimated
 * rows, and the local tables to read for it, each of which the role may read. It never covers the
 * rows of a key (`ownRowsOnly` is `false`), as only a question of NULLs, of every row, of a drop,
 * of a check or, as of 2026-12-20, of the values a narrower type would not fit, is counted leaf by
 * leaf.
 */
export interface LeafReadable {
  /** The question. */
  question: LeafQuestion;
  /** The table's estimated rows (`pg_class.reltuples`); `null` for none. */
  tuples: number | null;
  /** Always `false`: no key is counted leaf by leaf. */
  ownRowsOnly: false;
  /** The local tables to read for it, with their own estimates. */
  leaves: readonly Leaf[];
}

/**
 * What the leaves of a question counted leaf by leaf have given so far, which its answer is made
 * from: the sums of its count and of the table's rows, how many leaves are still to read, how many
 * there are, and whether its answer has a query to copy.
 */
export interface Sum {
  /** The rows counted so far, over the leaves read. */
  count: number;
  /** The rows the leaves read held, in the same reads. */
  tableRows: number;
  /**
   * The rows a narrower type changes without failing on them, over the leaves read (as of
   * 2026-12-20); `null` for a question of any other kind.
   */
  changed: number | null;
  /** How many leaves are still to read. */
  left: number;
  /** How many leaves the question has. */
  leaves: number;
  /** Whether the answer has a query to copy (`hasQueryThroughTable`). */
  query: boolean;
}

// Whether the answer of a question counted leaf by leaf has a query to copy (as of 2026-12-12): a
// query through the table would read a foreign table, list the rows of a partition the count
// leaves out (one the change detaches first, or drops as a table of its own), and leave out a
// partition whose detach is pending, which a dropped table's sum holds, so only the drop of a
// partitioned table with none of these has one, the rows of the table's partitions all listed
// through it. The count of a table with a foreign descendant has none (as of 2026-12-11)
function hasQueryThroughTable(question: LeafQuestion, leaves: readonly Leaf[]): boolean {
  return (
    isDropQuestion(question) &&
    question.reading.kind === 'partitions' &&
    !question.reading.foreign &&
    question.detached.length === 0 &&
    leaves.every(({ pending }) => !pending)
  );
}

// The rows changed when no leaf has been read (as of 2026-12-20): 0 for a question about a narrower
// type, `null` for any other, which has no such count
function changedOfNone(question: LeafQuestion): number | null {
  return question.counted === 'not_fitting' ? 0 : null;
}

/**
 * Starts the sum of a question counted leaf by leaf, with nothing counted and every leaf still to
 * read.
 *
 * @param question - The question.
 * @param leaves - The local tables read for it.
 * @returns The sum, with whether its answer has a query to copy.
 */
export function sumOf(question: LeafQuestion, leaves: readonly Leaf[]): Sum {
  return {
    count: 0,
    tableRows: 0,
    changed: changedOfNone(question),
    left: leaves.length,
    leaves: leaves.length,
    query: hasQueryThroughTable(question, leaves)
  };
}

// How many partitions, or tables, the sum of a question counted leaf by leaf is over, told only for
// the drop of a partitioned table that has some and for a check on a table counted leaf by leaf (as
// of 2026-12-12), whose words say it: partitions for a partitioned table, tables for a plain table
// with a foreign child, the table's own among them; none for any other question, and none for a
// table with no local table at all, which has nothing to say it of
function summedOf(
  question: LeafQuestion,
  leaves: number
): { partitions?: number; tables?: number } {
  if (leaves === 0) return {};
  if (
    isDropQuestion(question) ||
    (isCheckQuestion(question) && question.reading === 'partitions')
  ) {
    return { partitions: leaves };
  }
  return isCheckQuestion(question) && question.reading === 'tables' ? { tables: leaves } : {};
}

/**
 * Adds what the scan of one leaf gave to the sums of a question counted leaf by leaf, and, once the
 * last of its leaves is read, gives its answer, the sums, with a query to copy only where one
 * through the table would list what the sum counts (`Sum.query`); a row with no number the record
 * can hold, or a sum that is no longer one the record can hold exactly, is its answer at once,
 * naming the leaf (as of 2026-12-11).
 *
 * @param answers - The answers so far, by the question's finding; this adds the question's.
 * @param question - The question the leaf is read for.
 * @param sum - Its sum so far; updated here.
 * @param read - The row the leaf's scan gave and the leaf's name, if it is told.
 * @param read.row - The row, if any.
 * @param read.leaf - The leaf as `schema.table`; `undefined` for a table read for itself.
 */
export function addLeaf(
  answers: Map<number, Answer>,
  question: LeafQuestion,
  sum: Sum,
  read: { row: Record<string, unknown> | undefined; leaf: string | undefined }
): void {
  // 1. A leaf whose row is no number, or whose number makes a sum the record cannot hold exactly,
  // ends the question's count
  const numbers = numbersOf(question, read.row);
  const count = sum.count + (numbers?.count ?? 0);
  const tableRows = sum.tableRows + (numbers?.tableRows ?? 0);
  const changed = sum.changed === null ? null : sum.changed + (numbers?.changed ?? 0);
  if (
    numbers === undefined ||
    !Number.isSafeInteger(count) ||
    !Number.isSafeInteger(tableRows) ||
    (changed !== null && !Number.isSafeInteger(changed))
  ) {
    const failed = notANumber(question);
    answers.set(
      question.finding,
      read.leaf === undefined ? failed : { ...failed, leaf: read.leaf }
    );
    return;
  }

  // 2. The sums, and the answer when no leaf is left to read
  sum.count = count;
  sum.tableRows = tableRows;
  sum.changed = changed;
  sum.left -= 1;
  if (sum.left === 0) {
    const counts = { count, tableRows, changed, values: null };
    const rows = countedRows(question, counts, sum.query);
    answers.set(question.finding, { rows, ...summedOf(question, sum.leaves) });
  }
}

// The words of a partition the gate does not compare, which a count cannot judge the fate of: the
// partition and the table it belongs to, as the target names them
function notComparedWords(leaf: TableName, table: TableName): Words {
  const partition = asName(nameOfTable(leaf));
  return say`${partition} is a partition of ${asName(nameOfTable(table))} in a schema the gate does not compare`;
}

/**
 * Makes ready the questions of NULLs and of every row whose table has a foreign partition or child,
 * and those about what the drop of a partitioned table loses, with the leaves the role may read:
 * the local tables each is counted over (as of 2026-12-11).
 *
 * A leaf the role may not read, or an answer that is not understood, is the question's answer (the
 * first such leaf, by the query's order), and for a drop (as of 2026-12-12) so is a leaf in a
 * schema the gate does not compare (`compared`: `partition_not_compared`, with the words that name
 * the partition and its table as the target names it, and no leaf, as the words say it). Only a
 * drop asks it: a count of NULLs or of rows is not about what a drop does to a partition. A
 * question whose partitions and children are all foreign has no row to count, so it is counted as
 * none of none, as a foreign table's rows are never the migration's to check. The others are ready
 * as they are.
 *
 * @param session - The session the counts run in.
 * @param summed - The questions to count leaf by leaf, with their tables' estimated rows.
 * @param context - What the count lends this: the time left, the limits and the reason of a read
 * that gave no rows at this moment of the budget, whether the gate compares a table, and where an
 * answer goes: `give` for a question not counted, `settle` for one counted without a read.
 * @param context.left - The milliseconds the budget has left.
 * @param context.limits - The limits of the next read, from the time left.
 * @param context.notCounted - The reason a read that gave no rows comes to, at this moment.
 * @param context.compared - Whether the gate compares a table, by the names the target has.
 * @param context.give - Gives a question the answer of a count not made.
 * @param context.settle - Gives a question the answer of a count made without a read.
 * @returns The questions to scan leaf by leaf; the others are answered.
 */
export async function leafQuestions(
  session: WatchedSession,
  summed: readonly { question: LeafQuestion; tuples: number | null }[],
  context: {
    left: () => number;
    limits: () => ReadLimits;
    notCounted: (read: Unanswered) => NotCounted;
    compared: (table: TableName) => boolean;
    give: (question: RowQuestion, why: NotCounted) => void;
    settle: (question: RowQuestion, answer: Answer) => void;
  }
): Promise<LeafReadable[]> {
  // 1. The leaves of every such question asked of the target at once, with the time there is
  if (summed.length === 0) return [];
  if (context.left() <= 0) {
    for (const { question } of summed) {
      context.give(question, { reason: 'time_limit', over: false });
    }
    return [];
  }
  const asked = await readLeaves(
    session,
    summed.map(({ question }) => question),
    context.limits()
  );
  if ('unanswered' in asked) {
    for (const { question } of summed) context.give(question, context.notCounted(asked.unanswered));
    return [];
  }

  // 2. Each question by its leaves: an answer not understood fails it, a leaf the role may not read
  // or a drop's partition the gate does not compare withholds it, no leaf at all counts none, and
  // the rest are read leaf by leaf
  const ready: LeafReadable[] = [];
  for (const { question, tuples } of summed) {
    const found = asked.leaves.get(question.finding);
    if (found === undefined || found.found === 'failed') {
      const problem = found?.problem ?? ANSWER_NOT_UNDERSTOOD;
      context.give(question, { reason: 'failed', problem, over: false });
      continue;
    }
    const blocked = found.leaves.flatMap((leaf): { leaf: Leaf; reason: NotCountedReason }[] => {
      if (isDropQuestion(question) && !context.compared(leaf.table)) {
        return [{ leaf, reason: 'partition_not_compared' }];
      }
      return leaf.withheld === null ? [] : [{ leaf, reason: leaf.withheld }];
    });
    const [first] = blocked;
    if (first === undefined && found.leaves.length === 0) {
      const counts = { count: 0, tableRows: 0, changed: changedOfNone(question), values: null };
      const rows = countedRows(question, counts, false);
      context.settle(question, { rows, ...summedOf(question, 0) });
    } else if (first === undefined) {
      ready.push({ question, tuples, ownRowsOnly: false, leaves: found.leaves });
    } else if (first.reason === 'partition_not_compared') {
      const problem = notComparedWords(first.leaf.table, question.table);
      context.give(question, { reason: first.reason, problem, over: false });
    } else {
      const leaf = nameOfTable(first.leaf.table);
      context.give(question, { reason: first.reason, leaf, over: false });
    }
  }
  return ready;
}
