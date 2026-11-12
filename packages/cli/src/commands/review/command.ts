// `bfloo review`: a pull request's migrations replayed on a throwaway database at its base and its
// head, what they did compared and judged, and the result written as the PR comment and the review
// record. The repository and the files are handled here, around the pure report (`renderReview`)
// and the checked options (`optionsOf`)

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { connectionSettings } from '../../connection/settings.ts';
import { diffSnapshots } from '../../diff/compare.ts';
import { findingsOf } from '../../findings/rules.ts';
import { commitOf, gitRoot, mergeBaseOf } from '../../lib/git.ts';
import { errorCode, reason } from '../../lib/utils/error-code.ts';
import { asCommand, asPath, asVariable, say, type Words } from '../../lib/utils/words.ts';
import { json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { formatOf, JSON_OPTION } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { VERSION } from '../../program/version.ts';
import { replayMigrations } from '../../replay/replay.ts';
import { commentOf } from '../../review/comment.ts';
import { reviewRecordOf } from '../../review/record.ts';
import {
  DATABASE_VARIABLE,
  DEFAULT_HEAD,
  DEFAULT_TIME_LIMIT_MINUTES,
  MAX_TIME_LIMIT_MINUTES
} from './constants.ts';
import { optionsOf } from './options.ts';
import { exitCodeOf, refusal, renderReview, type WrittenFiles } from './report.ts';

// The hint that follows a ref or a merge base that can't be found: the history may be cut short
const FETCH_ALL = say`A shallow clone lacks the history before its newest commit: in CI, fetch the full history (${asCommand('actions/checkout')} with fetch-depth: 0).`;

// Writes a file, creating or replacing it; why it could not be, in words naming its path
function writeOutput(cwd: string, path: string, text: string): Words | undefined {
  try {
    writeFileSync(resolve(cwd, path), text);
    return undefined;
  } catch (error) {
    // A failure of the disk is a value; anything else is a bug
    const code = errorCode(error);
    if (code === undefined) throw error;
    return say`Couldn't write ${asPath(path)}: ${reason(code)}.`;
  }
}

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
  const repository = gitRoot(cwd, shell);
  if (repository.found !== 'root') {
    const why =
      repository.found === 'no_git'
        ? say`The review needs git, and there is no ${asCommand('git')} on the PATH.`
        : repository.found === 'outside'
          ? say`${asCommand('bfloo review')} runs inside a git repository, and ${asPath(cwd)} is in none.`
          : say`git couldn't say which repository ${asPath(cwd)} is in: ${repository.message}`;
    return refusal('no_repository', [why], format, 1);
  }
  const { root } = repository;

  // 3. The throwaway database's address, from its variable, as the config's `url` connections are
  // made: its TLS rules apply
  const url = shell[DATABASE_VARIABLE];
  if (url === undefined || url === '') {
    return refusal(
      'no_database',
      [
        say`${asVariable(DATABASE_VARIABLE)} isn't set: it holds the address of an empty throwaway PostgreSQL database for the replay (in GitHub Actions, a PostgreSQL service container).`
      ],
      format,
      1
    );
  }
  const made = connectionSettings(
    { url: { env: DATABASE_VARIABLE } },
    new Map([[DATABASE_VARIABLE, url]]),
    cwd
  );
  if ('problem' in made) {
    // The refusal of unchecked TLS tells of the config's key, which this database has none of
    const why =
      made.unverified === true
        ? say`${asVariable(DATABASE_VARIABLE)} asks for TLS that checks nothing on another machine's server: use sslmode=verify-full, or a database on localhost.`
        : made.problem;
    return refusal('no_database', [why], format, 1);
  }

  // 4. The commit each side names, then the merge base of the two: the review starts where the
  // head branched off the base, so a base that moved on since adds none of its migrations to the
  // head's replay
  const commits: string[] = [];
  for (const ref of [options.base, options.head]) {
    const commit = commitOf(root, ref, shell);
    if (commit === undefined) {
      return refusal(
        'unknown_ref',
        [say`'${ref}' names no commit in this repository. ${FETCH_ALL}`],
        format,
        1
      );
    }
    commits.push(commit);
  }
  const [baseCommit = '', headCommit = ''] = commits;
  const mergeBase = mergeBaseOf(root, baseCommit, headCommit, shell);
  if (mergeBase === undefined) {
    return refusal(
      'unknown_ref',
      [
        say`'${options.base}' and '${options.head}' share no commit this repository holds, so there is no point where the head branched off. ${FETCH_ALL}`
      ],
      format,
      1
    );
  }

  // 5. The migrations replayed from the merge base, a spinner for a person while they run
  const shown = format === 'text' ? progress?.({ transient: true }) : undefined;
  const task = shown?.task('Replaying the migrations…');
  // TODO(review): wire a signal from main.ts through Context to replayMigrations, so an interrupt
  // stops the running command and removes the checkouts (as of 2026-11-12)
  const replayed = await replayMigrations({
    repo: root,
    base: mergeBase,
    head: options.head,
    command: options.migrate,
    settings: made.settings,
    url,
    shell,
    timeLimit: options.timeLimit,
    ...(options.install === undefined ? {} : { install: options.install }),
    ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
  });

  // The spinner ended as the replay went, and a replay that stopped said
  if ('problem' in replayed) {
    task?.fail('The replay stopped');
    await shown?.finish();
    return refusal('replay_failed', [replayed.problem], format, 1);
  }
  task?.succeed('Replayed the migrations');
  await shown?.finish();

  // 6. What the head's migrations did, judged, and the record made of it. The record's base keeps
  // the ref as typed and holds the merge base's commit
  const { before, after } = replayed;
  const changes = diffSnapshots(before.snapshot, after.snapshot, { sameDatabase: true });
  const record = reviewRecordOf({
    version: VERSION,
    base: { ref: options.base, commit: mergeBase },
    head: { ref: options.head, commit: headCommit },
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
      text: `${JSON.stringify(record, null, 2)}\n`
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

  // 8. A write that failed ends the run with 1 and is said (as a `--json` document, instead of the
  // record, with --json); else the report or the record, and the code: 1 when the check failed
  const unwritten =
    failures.length === 0 ? undefined : refusal('write_failed', failures, format, 1);
  if (unwritten !== undefined && format === 'json') return unwritten;
  return {
    exitCode: unwritten?.exitCode ?? exitCodeOf(record),
    stdout: format === 'json' ? json(record) : renderReview(record, written),
    stderr: unwritten?.stderr ?? []
  };
}

/**
 * `bfloo review`: replays a pull request's migrations and reviews what they do. The team's own
 * migrate command (`--migrate`, run by the shell, after `--install` if given) runs in a checkout
 * of the base and then of the head (`--head`, `HEAD` when left out) on one empty throwaway
 * PostgreSQL database, whose address is in the variable `BFLOO_REPLAY_DATABASE_URL` (never an
 * option, as an option shows in the list of processes). The base is the point where the head
 * branched off `--base` (`git merge-base`), not `--base`'s tip: a base that gained migrations
 * since is not judged against what the pull request never changed. The team's tool is given the
 * address in `--url-variable` (`DATABASE_URL` when left out). Each command may run
 * `--time-limit` minutes (10 when left out, 35791 at most). The structure after each is compared,
 * the destructive and risky steps found, and the result printed; `--comment` writes the pull
 * request comment's Markdown to a file and `--record` the review record's JSON (two different
 * files).
 *
 * Exit code 0 when the check passes; 1 when it fails (a danger finding), and when the review
 * could not be made: no git repository, the database's variable missing or unusable, a ref that
 * names no commit or two with no commit in common, a database that isn't empty, or a command that
 * failed or timed out; and when a file can't be written, after the review is printed and the other
 * file written (with `--json`, the problem is printed instead of the record); 2 when `--base` or
 * `--migrate` is left out, `--time-limit` is no whole number of minutes from 1 to 35791, or
 * `--comment` and `--record` are one file.
 *
 * `--json` prints the review record as one line of JSON instead of the text, with the same exit
 * codes; a review that could not be made is a `--json` problem (`JsonProblem`) instead.
 */
export const REVIEW: Command = {
  summary: "Replays a pull request's migrations and reviews what they do",
  options: {
    base: {
      type: 'string',
      value: 'ref',
      description:
        "The pull request's base, a branch or a commit; the review starts where the head branched off it"
    },
    head: {
      type: 'string',
      value: 'ref',
      description: `The pull request's head; ${DEFAULT_HEAD} when left out`
    },
    migrate: {
      type: 'string',
      value: 'command',
      description: 'The command that runs your migrations, run in a shell in each checkout'
    },
    install: {
      type: 'string',
      value: 'command',
      description: "A command to run first in each checkout, such as 'npm ci'"
    },
    'url-variable': {
      type: 'string',
      value: 'name',
      description:
        'The variable your tool reads the database address from; DATABASE_URL when left out'
    },
    'time-limit': {
      type: 'string',
      value: 'minutes',
      description: `Minutes each command may run, 1 to ${MAX_TIME_LIMIT_MINUTES}; ${DEFAULT_TIME_LIMIT_MINUTES} when left out`
    },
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
