// What a review says in words, once, for both of its texts: the sentence of its verdict, the step
// to take after a failure, and the note under its direction. The terminal's report
// (`commands/review/report.ts`) and the pull request comment (`report/comment.ts`) both take them
// from here, so the two never word the same thing twice (as of 2026-11-22)

import { asCommand, say, type Words } from '@bfloo/words';

import type { ReviewRecord } from '../review/types.ts';
import { howMany } from './plural.ts';

// What a review's words are told from: the outcome, the counts, and what there is to list
type ReviewFacts = Pick<ReviewRecord, 'outcome' | 'counts' | 'findings' | 'changes'>;

/**
 * The sentence of a review's verdict: what blocks the pull request, or what is left to read, or
 * why there is nothing to.
 *
 * @param record - The review record.
 * @returns The sentence, without a stop: `1 danger blocks this pull request`, `no dangers; 1
 * warning and 2 notes to read`, `no destructive or risky steps` or `no schema changes`.
 */
export function verdictSentence(record: ReviewFacts): string {
  // 1. A failed review: the dangers that block, in the singular or the plural of the verb
  const { danger, warning, note } = record.counts;
  if (record.outcome === 'failed') {
    return `${danger} ${danger === 1 ? 'danger blocks' : 'dangers block'} this pull request`;
  }

  // 2. A pass with findings: the kinds there are to read, only those
  if (record.findings.length > 0) {
    const kinds = [
      ...(warning > 0 ? [howMany(warning, 'warning')] : []),
      ...(note > 0 ? [howMany(note, 'note')] : [])
    ];
    return `no dangers; ${kinds.join(' and ')} to read`;
  }

  // 3. A pass with none: changes that hold nothing risky, or no changes
  return record.changes.length === 0 ? 'no schema changes' : 'no destructive or risky steps';
}

/**
 * What to do about dangers that block: fix them, or have a person accept them at deploy, with the
 * command that accepts them marked as a command. The one place every text that says how a danger
 * is let through takes its words from: a review's next step (terminal and pull request comment)
 * and the gate's (as of 2026-11-22).
 *
 * @param dangers - How many dangers block; 1 gives the singular.
 * @returns The words, ended with a stop: `fix the danger, or have a person accept it at deploy
 * (bfloo gate --accept-danger).`
 */
export function acceptDangerWords(dangers: number): Words {
  // TODO(accept-danger): feature 2c adds accepting a danger in the pull request itself (an
  // accepted-dangers file approved in the PR's review); reword this next step then to say exactly
  // what a person does.
  return say`fix the ${dangers === 1 ? 'danger' : 'dangers'}, or have a person accept ${dangers === 1 ? 'it' : 'them'} at deploy (${asCommand('bfloo gate --accept-danger')}).`;
}

/**
 * What to do after a failed review: {@link acceptDangerWords}, for the dangers it found.
 *
 * @param record - The review record.
 * @returns The words, ended with a stop; `undefined` when the review passed, which has nothing to
 * do.
 */
export function nextWords(record: Pick<ReviewRecord, 'outcome' | 'counts'>): Words | undefined {
  if (record.outcome !== 'failed') return undefined;
  return acceptDangerWords(record.counts.danger);
}

/**
 * The note under a review's direction: where the head branched off the base, which is where the
 * review starts.
 *
 * @param head - The head's name, which is the current branch for a head given as `HEAD`.
 * @param base - The base's ref as it was typed.
 * @param mark - How each name is marked; left out: as it is, for the terminal, which shows a name
 * bold itself. The comment passes its code span.
 * @returns The note: `from where drop-nickname branched off main`.
 */
export function branchNote(
  head: string,
  base: string,
  mark: (text: string) => string = (text) => text
): string {
  return `from where ${mark(head)} branched off ${mark(base)}`;
}
