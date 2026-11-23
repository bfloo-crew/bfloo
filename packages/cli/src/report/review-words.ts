// What a review says in words, once, for both of its texts: the sentence of its verdict, the step
// to take after a failure, and the note under its direction. The terminal's report
// (`commands/review/report.ts`) and the pull request comment (`report/comment.ts`) both take them
// from here, so the two never word the same thing twice (as of 2026-11-22)

import { asCommand, asName, asPath, say, type Words } from '@bfloo/words';

import { ACCEPTED_DANGERS_FILE } from '../acceptance/constants.ts';
import type { ReviewRecord } from '../review/types.ts';
import { ACCEPT_DANGER_FLAG } from './constants.ts';
import { howMany } from './plural.ts';

// What a review's words are told from: the outcome, the counts, what there is to list, and the
// dangers that were accepted
type ReviewFacts = Pick<ReviewRecord, 'outcome' | 'counts' | 'findings' | 'changes' | 'accepted'>;

/**
 * The file that accepted a record's dangers: the path of the first entry that accepted one, from
 * the repository's root, which is how the record names it.
 *
 * @param record - The review record.
 * @returns The path; the project's usual `bfloo/accepted-dangers.yaml` when no entry accepted a
 * danger.
 */
export function acceptedFileOf(record: Pick<ReviewRecord, 'accepted'>): string {
  // The first danger a file accepted names the file; one accepted at deploy names none
  for (const accepted of record.accepted) {
    if (accepted.by === 'file') return accepted.entry.path;
  }
  return ACCEPTED_DANGERS_FILE;
}

/**
 * The sentence of a review's verdict: what blocks the pull request, what was accepted, or what is
 * left to read, or why there is nothing to.
 *
 * @param record - The review record.
 * @param file - How the file that accepted the dangers is named: a terminal shows it from where
 * bfloo runs; left out: the path the record holds.
 * @returns The sentence, without a stop: `1 danger blocks this pull request`, `nothing fails this
 * pull request; 1 danger accepted by bfloo/accepted-dangers.yaml`, `no dangers; 1 warning and 2
 * notes to read`, `no destructive or risky steps` or `no schema changes`.
 */
export function verdictSentence(record: ReviewFacts, file: string = acceptedFileOf(record)): Words {
  // 1. A failed review: the dangers no entry accepts, in the singular or the plural of the verb
  const { danger, warning, note } = record.counts;
  const accepted = record.accepted.length;
  if (record.outcome === 'failed') {
    const blocking = danger - accepted;
    return [`${blocking} ${blocking === 1 ? 'danger blocks' : 'dangers block'} this pull request`];
  }

  // 2. A pass that let dangers through: said, with the file that accepted them
  if (accepted > 0) {
    return say`nothing fails this pull request; ${howMany(accepted, 'danger')} accepted by ${asPath(file)}`;
  }

  // 3. A pass with findings: the kinds there are to read, only those
  if (record.findings.length > 0) {
    const kinds = [
      ...(warning > 0 ? [howMany(warning, 'warning')] : []),
      ...(note > 0 ? [howMany(note, 'note')] : [])
    ];
    return [`no dangers; ${kinds.join(' and ')} to read`];
  }

  // 4. A pass with none: changes that hold nothing risky, or no changes
  return [record.changes.length === 0 ? 'no schema changes' : 'no destructive or risky steps'];
}

/**
 * What to do about dangers that block: fix them, or accept them where the project says (as of
 * 2026-11-23). The one place every text that says how a danger is let through takes its words
 * from: a review's next step (terminal and pull request comment) and the gate's.
 *
 * A review's danger is accepted in the file, in the pull request, which a person approves in its
 * review. A gate's can be accepted in a pull request too, or at deploy with the command that
 * accepts every danger, which a person approves in a job of the deploy.
 *
 * @param dangers - How many dangers block; 1 gives the singular.
 * @param via - `review` or `gate`: whose next step it is.
 * @param file - The file to accept them in, as a person is shown its path.
 * @param entriesFollow - Whether the entries to paste are shown right after the words, which a
 * review's end with a colon for; left out: they are not.
 * @returns The words, ended with a stop (a colon for a review's followed by the entries): `fix the
 * danger, or accept it in bfloo/accepted-dangers.yaml in this pull request.`
 */
export function acceptDangerWords(
  dangers: number,
  via: 'review' | 'gate',
  file: string,
  entriesFollow = false
): Words {
  // 1. The words for one danger or for several
  const one = dangers === 1;
  const fix = `fix the ${one ? 'danger' : 'dangers'}`;
  const them = one ? 'it' : 'them';

  // 2. A review accepts in its pull request, which its stop depends on; a gate also at deploy
  if (via === 'review') {
    return say`${fix}, or accept ${them} in ${asPath(file)} in this pull request${entriesFollow ? ':' : '.'}`;
  }
  return say`${fix}, accept ${them} in ${asPath(file)} in a pull request, or accept ${them} at deploy with ${asCommand(`bfloo gate ${ACCEPT_DANGER_FLAG}`)}.`;
}

/**
 * What to do after a failed review: {@link acceptDangerWords}, for the dangers no entry accepts.
 *
 * @param record - The review record.
 * @param file - The file to accept them in, as a person is shown its path; left out: the
 * project's usual `bfloo/accepted-dangers.yaml`.
 * @param entriesFollow - Whether the entries to paste are shown right after the words; left out:
 * they are not (the pull request comment's next step).
 * @returns The words, ended with a stop; `undefined` when the review passed, which has nothing to
 * do.
 */
export function nextWords(
  record: Pick<ReviewRecord, 'outcome' | 'counts' | 'accepted'>,
  file: string = ACCEPTED_DANGERS_FILE,
  entriesFollow = false
): Words | undefined {
  if (record.outcome !== 'failed') return undefined;
  return acceptDangerWords(
    record.counts.danger - record.accepted.length,
    'review',
    file,
    entriesFollow
  );
}

/**
 * The note under the row of a danger that an entry of the file nearly names (as of 2026-11-23),
 * said once for the terminal's tree and the pull request comment.
 *
 * @param entryAt - Where the entry is, as a person is shown it: the file's path, a colon and the
 * entry's line.
 * @param written - What the entry wrote for the key that differs.
 * @param found - What the finding has for it.
 * @returns The words: `bfloo/accepted-dangers.yaml:5 names nikname: did you mean nickname?`.
 */
export function nearMissWords(entryAt: string, written: string, found: string): Words {
  return say`${asPath(entryAt)} names ${asName(written)}: did you mean ${asName(found)}?`;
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
