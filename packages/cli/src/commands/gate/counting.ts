// The step of `bfloo gate` that counts the rows its findings name in the target: what is asked, and
// whether it is asked at all (`--no-rows`, a target that has drifted, nothing countable), the count
// shown as the last line of the checklist. A count never changes the gate's outcome or its exit
// code: this only gives what the record and the text show beside the findings (as of 2026-12-10)

import type { Settings } from '@bfloo/database/connection/settings';

import type { Change } from '../../diff/types.ts';
import type { Finding } from '../../findings/types.ts';
import type { Checklist } from '../../pipeline/checklist.ts';
import { type CountedRows, countRows } from '../../rows/count.ts';
import { allNotCounted } from '../../rows/finding-rows.ts';
import { isReferringQuestion } from '../../rows/question-guards.ts';
import { questionsOf } from '../../rows/questions.ts';
import { tableKey } from '../../rows/table-name.ts';
import type { Snapshot } from '../../snapshot/types.ts';
import { countingStep } from './steps.ts';

/** What the step is given. */
export interface CountingInput {
  /** The checklist the step is a line of; none shows nothing, and the count still runs. */
  shown: Checklist | undefined;
  /** The environment whose database is the target, which the line names. */
  environment: string;
  /** How the target is reached. */
  settings: Settings;
  /** The findings of the head's migrations, as the record holds them. */
  findings: readonly Finding[];
  /** The changes the findings were made from, from the deployed commit's database to the head's. */
  changes: readonly Change[];
  /** The snapshot of the database the deployed commit's migrations make. */
  deployed: Snapshot;
  /**
   * The snapshot of the database the head's migrations make, which holds each unique key the
   * change adds (as of 2026-12-11).
   */
  head: Snapshot;
  /** Whether the target has drifted from what the deployed commit makes. */
  drifted: boolean;
  /** Whether `--no-rows` was given. */
  noRows: boolean;
  /** The seconds all the counts may take (`--rows-time-limit`). */
  limitSeconds: number;
  /** What counts the questions; `countRows` when left out. A spec gives its own. */
  count?: typeof countRows;
}

/**
 * Counts the rows the findings name, as the gate's step between judging and the record.
 *
 * **When nothing is asked of the target:**
 *
 * | The run                                    | The step gives                                  |
 * | ------------------------------------------ | ----------------------------------------------- |
 * | `--no-rows`                                | no counts, and nothing connects                 |
 * | No finding is one a count settles          | no counts, and nothing connects, and no line    |
 * | The target has drifted                     | every question `drift`, and nothing connects    |
 * | Every question is a key, a check or a foreign key the head's snapshot says cannot be counted (a column new in the change) | each its reason, nothing connects, and no line |
 *
 * Under drift the target is not what the deployed commit makes, and the questions take the target's
 * names from the deployed commit's database, so a count could read another table or column than the
 * finding means, and none is made.
 *
 * Otherwise the count runs (`countRows`), as one line of the checklist: `Counting rows in
 * production…`, then `Counted rows in production`, or `Could not count rows in production` when it
 * gave no number at all (a role that may read nothing, a second connection that could not be
 * opened, the time spent before the first scan).
 *
 * @param input - What the run has ({@link CountingInput}).
 * @returns What each finding's `rows` is, by its place, and the words for those that
 * `failed` ({@link CountedRows}); empty when nothing is asked.
 */
export async function countFindings(input: CountingInput): Promise<CountedRows> {
  // 1. `--no-rows`: nothing is asked, so nothing is even worked out
  const nothing: CountedRows = {
    rows: new Map(),
    problems: new Map(),
    leafNames: new Map(),
    partitions: new Map(),
    tables: new Map(),
    referenced: new Map(),
    labels: new Map(),
    checkedAgain: new Map()
  };
  if (input.noRows) return nothing;

  // 2. What the findings ask of the target, none when no finding is one a count settles
  const questions = questionsOf({
    findings: input.findings,
    changes: input.changes,
    deployed: input.deployed,
    head: input.head
  });
  if (questions.length === 0) return nothing;

  // 3. A target that has drifted is not counted: each question is told so, and nothing connects
  if (input.drifted) {
    return { ...nothing, rows: allNotCounted(questions, 'drift') };
  }

  // 4. The tables the gate compares: those of the deployed commit's snapshot, by their names (as of
  // 2026-12-12), which the count asks of a partition of a table the change drops
  const held = new Set(input.deployed.tables.map(tableKey));

  // 5. The count, as a line of the checklist that ends as failed when it gave no number at all; a
  // line only when something is asked of the target, as `countRows` answers a key it already knows
  // it cannot count (a new column), as it does a check (as of 2026-12-12), with its reason and
  // connects to nothing
  const words = countingStep(input.environment);
  const asked = questions.some(
    (question) => !isReferringQuestion(question) || question.unasked === null
  );
  const task = asked ? input.shown?.task(words.running) : undefined;
  const counted = await (input.count ?? countRows)({
    settings: input.settings,
    environment: input.environment,
    questions,
    compared: (table) => held.has(tableKey(table)),
    limitSeconds: input.limitSeconds
  });
  if ([...counted.rows.values()].some(({ notCounted }) => notCounted === null)) {
    task?.succeed(words.done);
  } else {
    task?.fail(words.failed);
  }
  return counted;
}
