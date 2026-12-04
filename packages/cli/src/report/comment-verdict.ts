// The verdict of the pull request comment: which banner it shows, and the sentence under the
// banner, real text so the verdict reads where no image loads (as of 2026-11-30)

import { plain } from '@bfloo/words';

import { inlineCode } from '../review/inline-code.ts';
import type { ReviewRecord } from '../review/types.ts';
import { type CommentPlace, NO_PLACE, notCheckedAnchor } from './comment-place.ts';
import { howMany } from './plural.ts';
import { acceptedTally } from './review-words.ts';
import { checkedKindsWords } from './scope-words.ts';
import type { CommentVerdict } from './types.ts';

// What a pass that let dangers through says of the entries that accepted them: the approver is
// to check each reason, in the words of the case
const EARLIER_ENTRY = 'an entry from before this pull request';

/**
 * Chooses the banner a record's comment shows: `failed` for a failed review, `accepted` for a pass
 * that let any danger through (an entry of the file, or the option of the gate), `passed` for any
 * other pass; a warning or a note does not change a pass's banner.
 *
 * @param record - The review record.
 * @returns The verdict.
 */
export function commentVerdict(record: Pick<ReviewRecord, 'outcome' | 'counts'>): CommentVerdict {
  if (record.outcome === 'failed') return 'failed';
  return record.counts.accepted > 0 ? 'accepted' : 'passed';
}

// What a pass that accepted dangers says of them: how many and by what, and what the approver is
// to check. By the file's new entries alone, by earlier entries alone, or both
function acceptedSentence(record: ReviewRecord, file: string): { clause: string; advice: string } {
  // 1. How the dangers were accepted
  const { fresh, earlier, flag } = acceptedTally(record);
  const total = fresh + earlier + flag;
  const dangers = howMany(total, 'danger');
  const one = total === 1;

  // 2. Every one by a new entry of the file
  if (earlier === 0 && flag === 0) {
    return {
      clause: `${dangers} accepted by ${inlineCode(file)}`,
      advice: `Approve this pull request only if ${one ? 'its' : 'each'} reason holds.`
    };
  }

  // 3. Every one by an earlier entry
  if (fresh === 0 && flag === 0) {
    return {
      clause: `${dangers} accepted by ${EARLIER_ENTRY}`,
      advice: `Check that ${one ? 'its' : 'each'} reason still holds.`
    };
  }

  // 4. A mix: the count, and how many of them were by an earlier entry
  const some = earlier === 0 ? '' : `, ${earlier} of them by ${EARLIER_ENTRY}`;
  return { clause: `${dangers} accepted${some}`, advice: 'Approve it only if each reason holds.' };
}

// The warnings and notes a pass leaves to read, only the kinds there are: `2 warnings and 1 note`;
// empty for a record with neither
function toRead(record: ReviewRecord): string {
  const { warning, note } = record.counts;
  return [
    ...(warning > 0 ? [howMany(warning, 'warning')] : []),
    ...(note > 0 ? [howMany(note, 'note')] : [])
  ].join(' and ');
}

/**
 * Writes the sentence under the banner, starting with the verdict's word in bold:
 *
 * - a failed review, `**Failed:** 4 dangers block this pull request.` (`blocks` for one; only the
 *   dangers no entry accepts);
 * - a pass that accepted dangers, `**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`.
 *   Approve this pull request only if its reason holds.`; for an earlier entry `1 danger accepted
 *   by an entry from before this pull request. Check that its reason still holds.`; for both, `2
 *   dangers accepted, 1 of them by an entry from before this pull request. Approve it only if each
 *   reason holds.`; the warnings and notes there are to read come after the count, `; 2 warnings
 *   to read`;
 * - a pass with warnings or notes, `**Passed:** no dangers in tables, columns, constraints,
 *   indexes and enum types; 2 warnings and 1 note to read.`, only the kinds there are;
 * - a pass with changes and no findings, `**Passed:** nothing destructive or risky found in
 *   tables, columns, constraints, indexes and enum types.`;
 * - a pass with no change, `**Passed:** no change to the tables, columns, constraints, indexes and
 *   enum types compared. [What it does not check](#user-content-bfloo-not-checked)`, a link to the
 *   anchor before "Not checked" in the last dropdown (`notCheckedAnchor`; `NOT_CHECKED_ANCHOR` says
 *   why the link carries GitHub's `user-content-` prefix; as of 2026-12-04).
 *
 * The five kinds are those a snapshot reads (`SNAPSHOT_CHECKED`): a pass speaks for them alone.
 *
 * @param record - The review record.
 * @param file - The file that accepted dangers as the comment names it: its path from the
 * repository's root.
 * @param place - The database and the folder the comment is about, which the link's anchor holds
 * ({@link CommentPlace}); left out: neither.
 * @returns The sentence, ending with a stop.
 */
export function verdictMarkdown(
  record: ReviewRecord,
  file: string,
  place: CommentPlace = NO_PLACE
): string {
  // 1. A failure: what blocks, never what an entry accepted
  const { danger, accepted } = record.counts;
  if (record.outcome === 'failed') {
    const blocking = danger - accepted;
    return `**Failed:** ${blocking} ${blocking === 1 ? 'danger blocks' : 'dangers block'} this pull request.`;
  }

  // 2. A pass that let dangers through, then what is left to read, then what the approver checks
  const reading = toRead(record);
  if (accepted > 0) {
    const { clause, advice } = acceptedSentence(record, file);
    return `**Passed:** ${clause}${reading === '' ? '' : `; ${reading} to read`}. ${advice}`;
  }

  // 3. A pass with warnings or notes: no dangers, and what there is to read
  const kinds = plain(checkedKindsWords());
  if (reading !== '') return `**Passed:** no dangers in ${kinds}; ${reading} to read.`;

  // 4. A pass with nothing to read: changes that hold nothing risky, or no change
  return record.changes.length === 0
    ? `**Passed:** no change to the ${kinds} compared. [What it does not check](#user-content-${notCheckedAnchor(place)})`
    : `**Passed:** nothing destructive or risky found in ${kinds}.`;
}
