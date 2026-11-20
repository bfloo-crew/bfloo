// `bfloo review`: a pull request's migrations replayed on a throwaway database at its base and its
// head, what they did compared and judged, and the result written as the PR comment and the review
// record. The repository and the files are handled here, around the pure report (`renderReview`)
// and the checked options (`optionsOf`)

import type { Words } from '@bfloo/words';

import { diffSnapshots } from '../../diff/compare.ts';
import { findingsOf } from '../../findings/rules.ts';
import { json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { checklistOf } from '../../pipeline/checklist.ts';
import { pipelineOptions } from '../../pipeline/options.ts';
import { refusal } from '../../pipeline/refusal.ts';
import { replayShown } from '../../pipeline/replaying.ts';
import {
  branchPointOf,
  commitsOf,
  headNameOf,
  repositoryOf,
  throwawayOf
} from '../../pipeline/repository.ts';
import { writeOutput } from '../../pipeline/write.ts';
import { formatOf, JSON_OPTION } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { VERSION } from '../../program/version.ts';
import { commentOf } from '../../review/comment.ts';
import { recordJson, recordText } from '../../review/record-json.ts';
import { reviewRecordOf } from '../../review/record.ts';
import { optionsOf } from './options.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// `REVIEW`'s run: the repository, the throwaway database and the two commits found, the
// migrations replayed from where the head branched off the base, and the review made and written,
// as a report, and the code the run ends with
async function run(values: OptionValues, { cwd, shell, progress }: Context): Promise<Outcome> {
  // 1. The options
  const format = formatOf(values);
  const options = optionsOf(values, cwd);
  if ('problems' in options) {
    return refusal('invalid_option', options.problems, format, 2);
  }

  // 2. The git repository the folder is in; why there is none, said by what git answered
  const repository = repositoryOf(cwd, shell, 'review');
  if ('problem' in repository) {
    return refusal('no_repository', [repository.problem], format);
  }
  const { root } = repository;

  // 3. The throwaway database's address, from its variable, as the config's `url` connections are
  // made: its TLS rules apply. With no address, bfloo starts a database itself in step 5
  const throwaway = throwawayOf(shell, cwd);
  if ('problem' in throwaway) {
    return refusal('no_database', [throwaway.problem], format);
  }

  // 4. The commit each side names, then the merge base of the two: the review starts where the
  // head branched off the base, so a base that moved on since adds none of its migrations to the
  // head's replay
  const commits = commitsOf(root, options.base, options.head, shell);
  if ('problem' in commits) {
    return refusal('unknown_ref', [commits.problem], format);
  }
  const branch = branchPointOf(root, options, commits, shell);
  if ('problem' in branch) {
    return refusal('unknown_ref', [branch.problem], format);
  }
  const { mergeBase } = branch;

  // 5. The migrations replayed from the merge base on the database given or started, a checklist
  // for a person while they run, each step kept as a line. The head is named as the report names it
  const headName = headNameOf(root, options.head, shell);
  const shown = checklistOf(format, progress);
  const replayed = await replayShown(
    {
      repo: root,
      base: mergeBase,
      head: options.head,
      command: options.migrate,
      shell,
      timeLimit: options.timeLimit,
      ...(options.install === undefined ? {} : { install: options.install }),
      ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
    },
    throwaway,
    options.postgresImage,
    shown,
    { base: options.base, head: headName }
  );
  await shown?.finish();
  if ('problem' in replayed) {
    return refusal(replayed.kind, [replayed.problem], format);
  }

  // 6. What the head's migrations did, judged, and the record made of it. The record's base keeps
  // the ref as typed and holds the merge base's commit
  const { before, after } = replayed;
  const changes = diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true });
  const record = reviewRecordOf({
    version: VERSION,
    base: { ref: options.base, commit: mergeBase },
    head: { ref: options.head, commit: commits.headCommit },
    changes,
    findings: findingsOf(changes),
    baseLeftOut: before.snapshot.leftOut,
    headLeftOut: after.snapshot.leftOut
  });

  // 7. The files asked for, only now that there is something to write; each is tried, and one that
  // can't be written is a problem naming its path, beside the files that were
  const wanted: { kind: keyof WrittenFiles; path: string; text: string }[] = [];
  if (options.comment !== undefined) {
    wanted.push({ kind: 'comment', path: options.comment, text: commentOf(record) });
  }
  if (options.record !== undefined) {
    wanted.push({
      kind: 'record',
      path: options.record,
      text: recordText(record)
    });
  }
  const written: WrittenFiles = {};
  const failures: Words[] = [];
  for (const { kind, path, text } of wanted) {
    const failed = writeOutput(cwd, path, text);
    if (failed === undefined) {
      written[kind] = path;
    } else {
      failures.push(failed);
    }
  }

  // 8. A write that failed ends the run with 4, as a review that could not be made, and is said
  // (as a `--json` document, instead of the record, with --json); else the report or the record,
  // and the code: 1 when the check failed. The report shows the branch's name for a head given
  // as `HEAD`; the record keeps the ref as typed
  const unwritten = failures.length === 0 ? undefined : refusal('write_failed', failures, format);
  if (unwritten !== undefined && format === 'json') return unwritten;
  return {
    exitCode: unwritten?.exitCode ?? exitCodeOf(record),
    stdout: format === 'json' ? json(recordJson(record)) : renderReview(record, written, headName),
    stderr: unwritten?.stderr ?? []
  };
}

/**
 * `bfloo review`: replays a pull request's migrations and reviews what they do. The team's own
 * migrate command (`--migrate`, run by the shell, after `--install` if given) runs in a checkout
 * of the base and then of the head (`--head`, `HEAD` when left out) on one empty throwaway
 * PostgreSQL database, whose address is in the variable `BFLOO_REPLAY_DATABASE_URL` (never an
 * option, as an option shows in the list of processes). With no address, bfloo starts a throwaway
 * PostgreSQL with Docker itself (from `--postgres-image`, `postgres:16-alpine` pinned by digest
 * when left out), on a port of localhost alone with a password made for the run, and removes it
 * when the run ends, whatever way it ends; it first removes the containers an interrupted run
 * left. The base is the point where the head branched off `--base` (`git merge-base`), not
 * `--base`'s tip: a base that gained migrations since is not judged against what the pull request
 * never changed. The team's tool is given the address in `--url-variable` (`DATABASE_URL` when
 * left out). Each command may run `--time-limit` minutes (10 when left out, 35791 at most). The
 * structure after each is compared, the destructive and risky steps found, and the result
 * printed; `--comment` writes the pull request comment's Markdown to a file and `--record` the
 * review record's JSON (two different files).
 *
 * Exit code 0 when the check passes; 1 when it fails (a danger finding), and for that alone; 2
 * when `--base` or `--migrate` is left out, `--time-limit` is no whole number of minutes from 1
 * to 35791, or `--comment` and `--record` are one file; 4 when the review could not be made: no
 * git repository, the database's variable unusable, or unset with Docker not installed or not
 * running or an image that can't be started, a ref that names no commit or two with no commit in
 * common, a database that isn't empty, a command that failed or timed out, or a file that can't
 * be written (after the review is printed and the other file written; with `--json`, the problem
 * is printed instead of the record). A pipeline thus tells a migration that is dangerous (1) from
 * a tool that could not check it (4).
 *
 * `--json` prints the review record as one line of JSON instead of the text, with the same exit
 * codes, and `--record` writes the same document: every key in snake_case (`recordJson`); a
 * review that could not be made is a `--json` problem (`JsonProblem`) instead.
 */
export const REVIEW: Command = {
  summary: "Replays a pull request's migrations and reviews what they do",
  options: {
    base: {
      type: 'string',
      value: 'ref',
      description:
        "The pull request's base, a branch or a commit; the review starts where the head branched off it",
      required: true
    },
    ...pipelineOptions("The pull request's head"),
    comment: {
      type: 'string',
      value: 'file',
      description: "Write the pull request comment's Markdown to this file"
    },
    record: {
      type: 'string',
      value: 'file',
      description: "Write the review record's JSON to this file"
    },
    json: JSON_OPTION
  },
  run
};
