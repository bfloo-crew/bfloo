// What a review says in words, once, for both of its texts: the sentence of its verdict, the step
// to take after a failure, and the note under its direction. The terminal's report
// (`commands/review/report.ts`) and the pull request comment (`report/comment.ts`) both take them
// from here, so the two never word the same thing twice (as of 2026-11-22)

import { asCommand, asKey, asName, asPath, say, sentence, type Words } from '@bfloo/words';

import { ACCEPTED_DANGERS_FILE } from '../acceptance/constants.ts';
import type { ReviewRecord } from '../review/types.ts';
import { ACCEPT_DANGER_FLAG, NEW_FILE_WORDS } from './constants.ts';
import { placeOf } from './place.ts';
import { howMany } from './plural.ts';

// What a review's words are told from: the outcome, the counts, what there is to list, and, in
// each finding, how it was accepted
type ReviewFacts = Pick<ReviewRecord, 'outcome' | 'counts' | 'findings' | 'changes'>;

/** The dangers a record accepted, told apart by how and by which entry. */
export interface AcceptedTally {
  /** Accepted by an entry of the file that is new in this pull request. */
  fresh: number;
  /** Accepted by an entry that the base's file already held. */
  earlier: number;
  /** Accepted by `--accept-danger`. */
  flag: number;
}

/**
 * Counts what a record accepted, by how it was accepted (as of 2026-11-23): the one place the
 * verdict's sentence and the comment's closing lines take their numbers from.
 *
 * @param record - The review record, whose findings say how each was accepted.
 * @returns The tally.
 */
export function acceptedTally(record: Pick<ReviewRecord, 'findings'>): AcceptedTally {
  const tally = { fresh: 0, earlier: 0, flag: 0 };
  for (const { accepted } of record.findings) {
    if (accepted === null) continue;
    if (accepted.by === 'flag') tally.flag += 1;
    else if (accepted.entry.new) tally.fresh += 1;
    else tally.earlier += 1;
  }
  return tally;
}

/**
 * The file that accepted a record's dangers: the path of the first entry that accepted one, from
 * the repository's root, which is how the record names it.
 *
 * @param record - The review record.
 * @returns The path; the project's usual `bfloo/accepted-dangers.yaml` when no entry accepted a
 * danger.
 */
export function acceptedFileOf(record: Pick<ReviewRecord, 'findings'>): string {
  // The first danger a file accepted names the file; one accepted at deploy names none
  for (const { accepted } of record.findings) {
    if (accepted?.by === 'file') return accepted.entry.path;
  }
  return ACCEPTED_DANGERS_FILE;
}

/**
 * What a pass says it let through, as the review's verdict and the gate's say it (as of
 * 2026-11-23): how many dangers, by what, and how many of them by an earlier entry.
 *
 * @param record - The review record, which has accepted at least one danger.
 * @param file - How the file that accepted the dangers is named.
 * @returns The words, without a stop: `1 danger accepted by bfloo/accepted-dangers.yaml` (every
 * entry new), `1 danger accepted earlier in bfloo/accepted-dangers.yaml` (every one earlier, and
 * nothing accepted by the flag), `2 dangers accepted by bfloo/accepted-dangers.yaml, 1 of them
 * earlier`, and, for a gate that `--accept-danger` let dangers through, `2 dangers accepted by
 * bfloo/accepted-dangers.yaml and --accept-danger`.
 */
export function acceptedWords(record: Pick<ReviewRecord, 'findings'>, file: string): Words {
  // 1. How many, and which entries
  const { fresh, earlier, flag } = acceptedTally(record);
  const dangers = howMany(fresh + earlier + flag, 'danger');

  // 2. Every one by an earlier entry: said as earlier, with no "by"
  if (earlier > 0 && fresh === 0 && flag === 0) {
    return say`${dangers} accepted earlier in ${asPath(file)}`;
  }

  // 3. By the file, the flag or both, and how many of them by an earlier entry
  const byFile = fresh + earlier > 0;
  const by = sentence([
    ...(byFile ? [asPath(file)] : []),
    ...(byFile && flag > 0 ? [' and '] : []),
    ...(flag > 0 ? [asKey(ACCEPT_DANGER_FLAG)] : [])
  ]);
  return say`${dangers} accepted by ${by}${earlier > 0 ? `, ${earlier} of them earlier` : ''}`;
}

/**
 * The sentence of a review's verdict: what blocks the pull request, what was accepted, or what is
 * left to read, or why there is nothing to.
 *
 * @param record - The review record.
 * @param file - How the file that accepted the dangers is named: a terminal shows it from where
 * bfloo runs; left out: the path the record holds.
 * @returns The sentence, without a stop: `1 danger blocks this pull request`, `nothing fails
 * this pull request; 1 danger accepted by bfloo/accepted-dangers.yaml` (`acceptedWords` tells
 * how), `no dangers; 1 warning and 2 notes to read`, `no destructive or risky steps found in what was
 * checked` or `no changes found in what was checked` (as of 2026-11-23).
 */
export function verdictSentence(record: ReviewFacts, file: string = acceptedFileOf(record)): Words {
  // 1. A failed review: the dangers no entry accepts, in the singular or the plural of the verb
  const { danger, warning, note, accepted } = record.counts;
  if (record.outcome === 'failed') {
    const blocking = danger - accepted;
    return [`${blocking} ${blocking === 1 ? 'danger blocks' : 'dangers block'} this pull request`];
  }

  // 2. A pass that let dangers through: said, with the file that accepted them
  if (accepted > 0) {
    return say`nothing fails this pull request; ${acceptedWords(record, file)}`;
  }

  // 3. A pass with findings: the kinds there are to read, only those
  if (record.findings.length > 0) {
    const kinds = [
      ...(warning > 0 ? [howMany(warning, 'warning')] : []),
      ...(note > 0 ? [howMany(note, 'note')] : [])
    ];
    return [`no dangers; ${kinds.join(' and ')} to read`];
  }

  // 4. A pass with none: changes that hold nothing risky, or no changes; either way only in what
  // was checked, as a snapshot reads tables, columns, constraints, indexes and enum types alone
  // (as of 2026-11-23)
  return [
    record.changes.length === 0
      ? 'no changes found in what was checked'
      : 'no destructive or risky steps found in what was checked'
  ];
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
 * @param newFile - Whether the head commit holds no such file yet, so the entries start one (as of
 * 2026-11-23): the words say so, `(a new file: start it with the line dangers:)`, after the
 * pull request; left out: they do not.
 * @returns The words, ended with a stop (a colon for a review's followed by the entries): `fix the
 * danger, or accept it in bfloo/accepted-dangers.yaml in this pull request.`
 */
export function acceptDangerWords(
  dangers: number,
  via: 'review' | 'gate',
  file: string,
  entriesFollow = false,
  newFile = false
): Words {
  // 1. The words for one danger or for several, and for a file that has to be started
  const one = dangers === 1;
  const fix = `fix the ${one ? 'danger' : 'dangers'}`;
  const them = one ? 'it' : 'them';
  const start = newFile ? ` ${NEW_FILE_WORDS}` : '';

  // 2. A review accepts in its pull request, which its stop depends on; a gate also at deploy
  if (via === 'review') {
    return say`${fix}, or accept ${them} in ${asPath(file)} in this pull request${start}${entriesFollow ? ':' : '.'}`;
  }
  return say`${fix}, accept ${them} in ${asPath(file)} in a pull request${start}, or accept ${them} at deploy with ${asCommand(`bfloo gate ${ACCEPT_DANGER_FLAG}`)}.`;
}

/**
 * What to do after a failed review: {@link acceptDangerWords}, for the dangers no entry accepts.
 *
 * @param record - The review record.
 * @param file - The file to accept them in, as a person is shown its path; left out: the
 * project's usual `bfloo/accepted-dangers.yaml`.
 * @param entriesFollow - Whether the entries to paste are shown right after the words; left out:
 * they are not (the pull request comment's next step).
 * @param newFile - Whether the head commit holds no such file yet ({@link acceptDangerWords});
 * left out: it does.
 * @returns The words, ended with a stop; `undefined` when the review passed, which has nothing to
 * do.
 */
export function nextWords(
  record: Pick<ReviewRecord, 'outcome' | 'counts'>,
  file: string = ACCEPTED_DANGERS_FILE,
  entriesFollow = false,
  newFile = false
): Words | undefined {
  if (record.outcome !== 'failed') return undefined;
  return acceptDangerWords(
    record.counts.danger - record.counts.accepted,
    'review',
    file,
    entriesFollow,
    newFile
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
 * The note under the row of a danger that an entry of the file nearly names at the gate by a name
 * (as of 2026-11-23): there the usual cause is a pull request before the deploy that renamed the
 * object, which the gate cannot see (it compares the commit deployed and the head alone), so the
 * note says what the gate knows, the two names, and what to do, never that a rename happened.
 *
 * @param entryAt - Where the entry is, as a person is shown it: the file's path, a colon and the
 * entry's line.
 * @param written - The name the entry wrote.
 * @param deployed - The commit deployed as the report names it (`commitWords`): `main 35e3b30`.
 * @param found - The name the finding has, which is the commit deployed's.
 * @returns The words: `bfloo/accepted-dangers.yaml:2 accepts it as nickname; the commit deployed,
 * main 35e3b30, has it as nick: accept it under that name for this deploy`.
 */
export function deployedNameWords(
  entryAt: string,
  written: string,
  deployed: string,
  found: string
): Words {
  return say`${asPath(entryAt)} accepts it as ${asName(written)}; the commit deployed, ${deployed}, has it as ${asName(found)}: accept it under that name for this deploy`;
}

/**
 * The note under the row of a danger accepted by an earlier entry (as of 2026-11-23): where the
 * entry stands in time, and the thing to do about it. The terminal's tree has it; the comment's
 * bullet says `accepted earlier` itself and closes with a line of its own.
 *
 * @param via - `review`: the entry is older than the pull request; `gate`: it was already
 * deployed.
 * @returns The words: `the entry is older than this pull request: check that its reason still
 * holds`.
 */
export function earlierNoteWords(via: 'review' | 'gate'): Words {
  const when = via === 'review' ? 'is older than this pull request' : 'was already deployed';
  return [`the entry ${when}: check that its reason still holds`];
}

/**
 * The note under the row of a danger that an entry for another database names, on every key the
 * run compares (as of 2026-11-23), said once for the terminal's tree and the pull request comment.
 *
 * @param entryAt - Where the entry is, as a person is shown it: the file's path, a colon and the
 * entry's line.
 * @param entryDatabase - The database the entry applies to.
 * @param runDatabase - The run's database; left out for a review that named none.
 * @returns The words: `bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this
 * run named no database (--db)`, or `...; this run checks main`.
 */
export function skippedWords(
  entryAt: string,
  entryDatabase: string,
  runDatabase: string | undefined
): Words {
  const run =
    runDatabase === undefined
      ? say`this run named no database (${asKey('--db')})`
      : say`this run checks ${asName(runDatabase)}`;
  return say`${asPath(entryAt)} accepts this for the database ${asName(entryDatabase)}; ${run}`;
}

/**
 * The note that the project's file has changes the run does not read (as of 2026-11-23): the run
 * reads the commit, never the working folder.
 *
 * @param file - The file as a person is shown its path.
 * @param via - `review` or `gate`: which command reads the commit.
 * @param head - The head as the report names it.
 * @param commit - The head's commit, in full.
 * @returns The words: `bfloo/accepted-dangers.yaml has changes that are not committed: the review
 * reads the commit (drop-nickname 751f309)`; a head that is the commit's hash is shown once.
 */
export function uncommittedWords(
  file: string,
  via: 'review' | 'gate',
  head: string,
  commit: string
): Words {
  // The head and its short commit, as the direction says them
  const place = placeOf(head, commit);
  const at =
    place.commit === undefined ? asName(place.name) : say`${asName(place.name)} ${place.commit}`;
  return say`${asPath(file)} has changes that are not committed: the ${via} reads the commit (${at})`;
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
