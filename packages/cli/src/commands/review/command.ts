// `bfloo review`: a pull request's migrations replayed on a throwaway database at its base and its
// head, what they did compared and judged, and the result written as the PR comment and the review
// record. The repository and the files are handled here, around the pure report (`renderReview`)
// and the checked options (`optionsOf`)

import { json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { acceptedDangersOf } from '../../pipeline/accepted-dangers.ts';
import { checklistOf } from '../../pipeline/checklist.ts';
import { DATABASE_VARIABLE } from '../../pipeline/constants.ts';
import { judge, replayOrRefuse } from '../../pipeline/judge.ts';
import { refusal } from '../../pipeline/refusal.ts';
import {
  branchPointOf,
  commitsOf,
  headNameOf,
  repositoryOf,
  throwawayOf
} from '../../pipeline/repository.ts';
import {
  chooseReviewMajor,
  databaseKeysOf,
  majorSourceWords
} from '../../pipeline/review-major.ts';
import { hasSubmodules } from '../../pipeline/submodules.ts';
import type { RunProblem } from '../../pipeline/types.ts';
import { writeOutput } from '../../pipeline/write.ts';
import { formatOf } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { unknownTarget } from '../../program/unknown-target.ts';
import { VERSION } from '../../program/version.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { optionsHelp, wrongCall } from '../../program/wrong-call.ts';
import { loadConfig } from '../../project/load.ts';
import { targetsOf } from '../../project/targets.ts';
import { commentOf } from '../../report/comment.ts';
import type { FooterNotes } from '../../report/footer.ts';
import { recordJson, recordText } from '../../review/record-json.ts';
import { reviewRecordOf } from '../../review/record.ts';
import { optionsOf, REVIEW_OPTIONS } from './options.ts';
import { exitCodeOf, renderReview, type WrittenFiles } from './report.ts';

// `REVIEW`'s run: the repository, the throwaway database and the two commits found, the
// migrations replayed from where the head branched off the base, and the review made and written,
// as a report, and the code the run ends with
async function run(values: OptionValues, { cwd, shell, progress }: Context): Promise<Outcome> {
  // 1. The options
  const format = formatOf(values);
  const options = optionsOf(values, cwd);
  if ('problems' in options) {
    return wrongCall(options.problems, optionsHelp('review'), format);
  }

  // 2. The project's config: a review needs none, so a folder without one goes on without it. A
  // config it can't use, with problems or that can't be read, is a wrong call, said as every
  // command says it (`withoutConfig`) before anything slow starts, as a key it holds, such as a
  // database's `postgres_version`, would not be followed. With a sound one, the database `--db`
  // names must be one it covers, and the names the accepted dangers give are checked against its
  // databases
  const loaded = loadConfig(cwd);
  if (loaded.found === 'problems' || loaded.found === 'unreadable') {
    return withoutConfig(loaded, cwd, format, 2);
  }
  const databases = loaded.found === 'config' ? Object.keys(loaded.config.databases) : undefined;
  if (loaded.found === 'config' && options.database !== undefined) {
    const chosen = targetsOf(loaded.config, { database: options.database });
    if ('problem' in chosen) {
      return unknownTarget(chosen, format);
    }
  }

  // 2a. The PostgreSQL major the replay runs on, from what the person and the config said, before
  // anything slow: the option, else the `postgres_version` of the databases this run replays (every
  // database, or the one `--db` names), which must agree, else the major of a database given in
  // the variable, else the default. A call whose keys disagree is a wrong call
  const major = chooseReviewMajor({
    ...(options.postgresVersion === undefined ? {} : { option: options.postgresVersion }),
    databases:
      loaded.found === 'config' ? databaseKeysOf(loaded.config.databases, options.database) : [],
    given: (shell[DATABASE_VARIABLE] ?? '') !== ''
  });
  if ('problem' in major) {
    return wrongCall([major.problem], major.next, format);
  }
  const source = majorSourceWords(major.expected);
  const notes: FooterNotes = source === undefined ? {} : { source };

  // 3. The git repository the folder is in; why there is none, said by what git answered
  const repository = repositoryOf(cwd, shell);
  if ('problem' in repository) {
    return refusal('no_repository', [repository.problem], format, 'review');
  }
  const { root } = repository;

  // 4. The throwaway database's address, from its variable, as the config's `url` connections are
  // made: its TLS rules apply. With no address, bfloo starts a database itself in step 5
  const throwaway = throwawayOf(shell, cwd);
  if ('problem' in throwaway) {
    return refusal('no_database', [throwaway.problem], format, 'review');
  }

  // 5. The commit each side names, then the merge base of the two: the review starts where the
  // head branched off the base, so a base that moved on since adds none of its migrations to the
  // head's replay
  const commits = commitsOf(
    root,
    { ref: options.start, option: options.startOption },
    options.head,
    shell
  );
  if ('problem' in commits) {
    return refusal('unknown_ref', [commits.problem], format, 'review');
  }
  const branch = branchPointOf(root, { base: options.start, head: options.head }, commits, shell);
  if ('problem' in branch) {
    return refusal('unknown_ref', [branch.problem], format, 'review');
  }
  const { mergeBase } = branch;

  // 6. The accepted dangers, read from the head commit and checked before the throwaway database
  // starts or a migration runs, so a file with problems is told in seconds; its entries are matched
  // to the findings in step 8
  const acceptedFile = acceptedDangersOf({
    root,
    cwd,
    commit: commits.headCommit,
    base: mergeBase,
    shell,
    format,
    command: 'review',
    ...(databases === undefined ? {} : { databases })
  });
  if ('outcome' in acceptedFile) {
    return acceptedFile.outcome;
  }

  // 7. The migrations replayed from the merge base on the database given or started, a checklist
  // for a person while they run, each step kept as a line, on the major chosen in step 2a (the
  // database given may leave it to that database's own, which the replay reads when it answers, as
  // of 2026-11-25). The head is named as the report names it
  const headName = headNameOf(root, options.head, shell);
  const shown = checklistOf(format, progress);
  const replayed = await replayOrRefuse({
    options,
    expected: major.expected,
    repo: root,
    startCommit: mergeBase,
    headCommit: commits.headCommit,
    headName,
    shell,
    environment: shell,
    throwaway,
    shown,
    format,
    command: 'review'
  });
  if ('outcome' in replayed) return replayed.outcome;
  await shown?.finish();

  // 8. What the head's migrations did, judged, the dangers the file accepts among them, and the
  // record made of it. The record's base keeps the ref as typed and holds the merge base's commit,
  // and says whether either commit has git submodules, which the replay did not check out. The
  // entries to paste name the database only when `--db` did
  const { accepting, ...judged } = judge({
    replayed,
    file: acceptedFile,
    ...(options.database === undefined
      ? {}
      : { database: options.database, entryDatabase: options.database })
  });
  const record = reviewRecordOf({
    version: VERSION,
    base: { ref: options.start, commit: mergeBase },
    head: { ref: options.head, commit: commits.headCommit },
    ...judged,
    submodules: hasSubmodules(root, [mergeBase, commits.headCommit], shell),
    ...(options.database === undefined ? {} : { database: options.database })
  });

  // 9. The files asked for, only now that there is something to write; each is tried, and one that
  // can't be written is a problem naming its path, beside the files that were
  const wanted: { kind: keyof WrittenFiles; path: string; text: string }[] = [];
  if (options.comment !== undefined) {
    wanted.push({
      kind: 'comment',
      path: options.comment,
      text: commentOf(record, headName, { ...accepting, file: acceptedFile.path }, notes)
    });
  }
  if (options.record !== undefined) {
    wanted.push({
      kind: 'record',
      path: options.record,
      text: recordText(record)
    });
  }
  const written: WrittenFiles = {};
  const failures: RunProblem[] = [];
  for (const { kind, path, text } of wanted) {
    const failed = writeOutput(cwd, path, text);
    if (failed === undefined) {
      written[kind] = path;
    } else {
      failures.push(failed);
    }
  }

  // 10. A write that failed ends the run with 4, as a review that could not be made, and is said
  // (as a `--json` document, instead of the record, with --json); else the report or the record,
  // and the code: 1 when the check failed. The report shows the branch's name for a head given
  // as `HEAD`; the record keeps the ref as typed
  const unwritten =
    failures.length === 0
      ? undefined
      : refusal('write_failed', failures, format, 'review', shown?.shows() === true);
  if (unwritten !== undefined && format === 'json') return unwritten;
  return {
    exitCode: unwritten?.exitCode ?? exitCodeOf(record),
    stdout:
      format === 'json'
        ? json(recordJson(record))
        : renderReview(record, written, headName, accepting, notes),
    stderr: unwritten?.stderr ?? []
  };
}

/**
 * `bfloo review`: replays a pull request's migrations and reviews what they do. The team's own
 * migrate command (`--migrate`, run by the shell, after `--install` if given) runs in a checkout
 * of the base and then of the head (`--head`, `HEAD` when left out) on one empty throwaway
 * PostgreSQL database, whose address is in the variable `BFLOO_REPLAY_DATABASE_URL` (never an
 * option, as an option shows in the list of processes). With no address, bfloo starts a throwaway
 * PostgreSQL with Docker itself (from `--postgres-image`, the pinned image of the major chosen,
 * when left out), on a port of localhost alone with a password made for the run, and removes it
 * when the run ends, whatever way it ends; it first removes the containers an interrupted run
 * left. The major it replays on is chosen in this order (`chooseReviewMajor`, as of 2026-11-25):
 * `--postgres-version` (15 to 18); else the `postgres_version` of the config's databases the run
 * replays (all of them, or the one `--db` names), which must agree where they are set; else the
 * major of a database given in the variable; else 16. The footer says where the major came from
 * when it is not the default (the option, the config, or the variable).
 * The base is the point where the head branched off `--base` (`git merge-base`), not
 * `--base`'s tip: a base that gained migrations since is not judged against what the pull request
 * never changed. The team's tool is given the address in `--url-variable` (`DATABASE_URL` when
 * left out). Each command may run `--time-limit` minutes (10 when left out, 35791 at most). The
 * structure after each is compared, the destructive and risky steps found, and the result
 * printed; `--comment` writes the pull request comment's Markdown to a file and `--record` the
 * review record's JSON (two different files).
 *
 * A danger finding that an entry of the project's `bfloo/accepted-dangers.yaml` at the head commit
 * accepts (the same code, the same object and facts, and no `database` or the one `--db` names)
 * is let through, and said so in the text and the record (the finding's `accepted`, with the
 * entry's file, line and reason): a review whose every danger is accepted passes (as of
 * 2026-11-23). An entry is new when the file at the merge base holds no entry with the same code,
 * database and keys; an older one still accepts, and the text and the record say it is earlier
 * (`new`: `false`). A danger no entry accepts fails it, and its next step gives the entries to
 * paste. A review without `--db` matches only the entries that name no database.
 *
 * Exit code 0 when the check passes; 1 when it fails (a danger finding no entry accepts), and for
 * that alone; 2 when `--base` or `--migrate` is left out, `--time-limit` is no whole number of
 * minutes from 1 to 35791, `--postgres-version` is no whole number from 15 to 18 (its value
 * echoed), the `postgres_version` of the databases the run replays are set to different majors and
 * no `--postgres-version` is given, `--db` is no name by the config's rule or (where the folder's
 * config is sound) names a database it doesn't cover, `--comment` and `--record` are one file, or
 * the project's config has problems or can't be read (said as every command says it, with its
 * problems and the link to the config's page, before anything starts; as of 2026-11-27); 4 when
 * the review could not be made: no git repository, the database's variable unusable, or unset with
 * Docker not installed or not running or an image that can't be started, a ref that names no
 * commit or two with no commit in common, a `bfloo/accepted-dangers.yaml` at the head commit that
 * breaks a rule (read and checked before the throwaway database starts or a migration runs; as of
 * 2026-11-23; a file of more than 1 MiB is such a problem), a database that isn't empty, a given
 * database another bfloo run holds the lock of (`no_database`; as of 2026-11-23), a throwaway on a
 * PostgreSQL major other than the one chosen, or a database given on one bfloo has no image for
 * (its version is read once it answers, before any command runs, and kept in the record as
 * `postgres_version`; as of 2026-11-25), a command that failed or timed out, a
 * migrate command that ended with exit code 0 and made no tables at either commit
 * (`replay_failed`, so a command that does nothing is no pass; as of 2026-11-23), or a file that
 * can't be written (after the review is printed and the other file written; with `--json`, the
 * problem is printed instead of the record). A pipeline thus tells a migration that is dangerous
 * (1) from a tool that could not check it (4).
 *
 * The project's config is not needed: where the folder has a sound one, `--db` and the `database`
 * of each accepted danger are checked against its databases; where it has none, they are not. The
 * accepted dangers are read from the project's folder at the head commit: the nearest folder at
 * or above where the review runs that holds a `bfloo/` folder, else the repository's root.
 *
 * `--json` prints the review record as one line of JSON instead of the text, with the same exit
 * codes, and `--record` writes the same document: every key in snake_case (`recordJson`); a
 * review that could not be made is a `--json` problem (`JsonProblem`) instead.
 */
export const REVIEW: Command = {
  summary: "replay a pull request's migrations on a throwaway database and report what they do",
  examples: [
    'bfloo review --base main --migrate "npx prisma migrate deploy"',
    'bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate" --comment comment.md'
  ],
  exitCodes: [
    [0, 'passed'],
    [1, 'a danger nothing accepts'],
    [2, 'a wrong call'],
    [4, 'could not be made']
  ],
  options: REVIEW_OPTIONS,
  run
};
