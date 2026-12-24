// `bfloo review`: a pull request's migrations replayed on a throwaway database at its base and its
// head, what they did compared and judged, and the result written as the PR comment and the review
// record. The repository and the files are handled here, around the pure report (`renderReview`)
// and the checked options (`optionsOf`)

import { COULD_NOT_BE_MADE } from '../../output/constants.ts';
import { escapedJson, json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { acceptedDangersOf } from '../../pipeline/accepted-dangers.ts';
import { checklistOf } from '../../pipeline/checklist.ts';
import { DATABASE_VARIABLE } from '../../pipeline/constants.ts';
import { judge, noneListedRefusal, noTablesRefusal, replayOrRefuse } from '../../pipeline/judge.ts';
import { refusal, refused } from '../../pipeline/refusal.ts';
import { removedSchemas } from '../../pipeline/removed-schemas.ts';
import {
  branchPointOf,
  commitsOf,
  headNameOf,
  repositoryOf,
  throwawayOf
} from '../../pipeline/repository.ts';
import { chooseReviewImage, databaseImagesOf } from '../../pipeline/review-image.ts';
import {
  chooseReviewMajor,
  databaseKeysOf,
  majorSourceWords
} from '../../pipeline/review-major.ts';
import { chooseReviewSchemas, databaseSchemasOf } from '../../pipeline/review-schemas.ts';
import { runOf } from '../../pipeline/run-facts.ts';
import { hasSubmodules } from '../../pipeline/submodules.ts';
import type { Refused, RunProblem } from '../../pipeline/types.ts';
import { writeOutput } from '../../pipeline/write.ts';
import { formatOf } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { unknownTarget } from '../../program/unknown-target.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { optionsHelp, wrongCall } from '../../program/wrong-call.ts';
import { folderInRepository } from '../../project/in-repository.ts';
import { loadConfig } from '../../project/load.ts';
import { targetsOf } from '../../project/targets.ts';
import { commentOf } from '../../report/comment.ts';
import type { FooterNotes } from '../../report/footer.ts';
import { recordJson, recordText } from '../../review/record-json.ts';
import { reviewRecordOf } from '../../review/record.ts';
import { recordReferencesOf } from '../../review/references.ts';
import { schemasOf } from '../../review/schemas.ts';
import { recordScript } from '../../review/sql-script.ts';
import { VERSION } from '../../version/version.ts';
import { notRunOutcome } from './not-run.ts';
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

  // 2. The project's config, which a review needs: it lists the schemas to compare. With none, or
  // one that has problems or can't be read, the review could not be made (exit 4, as for a gate),
  // said as every command says it and before anything slow starts, as a key it holds, such as a
  // database's `version`, would not be followed. The database `--db` names must be one the config
  // covers, and the names the accepted dangers give are checked against its databases
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd, format, COULD_NOT_BE_MADE);
  }
  const { config, root: project } = loaded;
  const databases = Object.keys(config.databases);
  if (options.database !== undefined) {
    const chosen = targetsOf(config, { database: options.database });
    if ('problem' in chosen) {
      return unknownTarget(chosen, format);
    }
  }

  // 3. The PostgreSQL major the replay runs on, and the image the throwaway starts from, from what
  // the person and the config said, before anything slow. The major: the option, else the
  // `version` of the databases this run replays (every database, or the one `--db` names), which
  // must agree, else the major of a database given in the variable, else the default. The image:
  // the option, else the `image` of the same databases, which must agree too, else the pinned image
  // of the major. A call whose keys disagree is a wrong call
  const given = (shell[DATABASE_VARIABLE] ?? '') !== '';
  const major = chooseReviewMajor({
    ...(options.engineVersion === undefined ? {} : { option: options.engineVersion }),
    databases: databaseKeysOf(config.databases, options.database),
    given
  });
  if ('problem' in major) {
    return wrongCall([major.problem], major.next, format);
  }
  const image = chooseReviewImage({
    ...(options.engineImage === undefined ? {} : { option: options.engineImage }),
    databases: databaseImagesOf(config.databases, options.database)
  });
  if ('problem' in image) {
    return wrongCall([image.problem], image.next, format);
  }

  // What the footer adds: where the major came from, and, only when the config gave the image, the
  // image it started the throwaway from, or, for a database given, a note that it was not used;
  // the variable that gives a database, which the comment names where one was given
  const source = majorSourceWords(major.expected);
  const fromConfig = image.found === 'config' ? image : undefined;
  const notes: FooterNotes = {
    variable: DATABASE_VARIABLE,
    ...(source === undefined ? {} : { source }),
    ...(fromConfig === undefined || given ? {} : { image: fromConfig.image }),
    ...(fromConfig === undefined || !given
      ? {}
      : {
          imageNotUsed: {
            image: fromConfig.image,
            databases: fromConfig.databases,
            variable: DATABASE_VARIABLE
          }
        })
  };

  // 4. The schemas the replay compares: the `schemas` of the databases this run replays, which
  // must name the same ones, as one throwaway database serves them all. Lists that differ are a
  // wrong call
  const chosenSchemas = chooseReviewSchemas(databaseSchemasOf(config.databases, options.database));
  if ('problem' in chosenSchemas) {
    return wrongCall([chosenSchemas.problem], chosenSchemas.next, format);
  }
  const { schemas } = chosenSchemas;

  // 5. The git repository the folder is in; why there is none, said by what git answered
  const repository = repositoryOf(cwd, shell);
  if ('problem' in repository) {
    return refusal('no_repository', [repository.problem], format, 'review');
  }
  const { root } = repository;

  // 6. The commit each side names, then the merge base of the two: the review starts where the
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

  // From here the two commits are known, so a run that could not be made is also said in the
  // comment and the summary asked for, as a review that could not run (`notRunOutcome`). A config
  // above the repository has no folder in it to name
  const notRun = (ending: Refused): Outcome =>
    notRunOutcome({
      refused: ending,
      options,
      root,
      cwd,
      folder: folderInRepository(root, project) ?? '',
      commits: { base: mergeBase, head: commits.headCommit }
    });

  // 7. The throwaway database's address, from its variable, as the config's `url` connections are
  // made: its TLS rules apply. With no address, bfloo starts a database itself in step 9. It is
  // read after the commits, so an address that can't be used is said in the comment too
  const throwaway = throwawayOf(shell, cwd);
  if ('problem' in throwaway) {
    return notRun(refused('no_database', throwaway.problem, format, 'review'));
  }

  // 8. The accepted dangers, read from the head commit and checked before the throwaway database
  // starts or a migration runs, so a file with problems is told in seconds; its entries are matched
  // to the findings in step 12
  const acceptedFile = acceptedDangersOf({
    root,
    cwd,
    project,
    commit: commits.headCommit,
    base: mergeBase,
    tip: commits.startCommit,
    shell,
    format,
    command: 'review',
    databases
  });
  if ('outcome' in acceptedFile) {
    return notRun(acceptedFile);
  }

  // 9. The migrations replayed from the merge base on the database given or started, a checklist
  // for a person while they run, each step kept as a line, on the major chosen in step 3 (the
  // database given may leave it to that database's own, which the replay reads when it answers, as
  // of 2026-11-25). The head is named as the report names it
  const headName = headNameOf(root, options.head, shell);
  const shown = checklistOf(format, progress);
  const replayed = await replayOrRefuse({
    options: image.found === 'none' ? options : { ...options, engineImage: image.image },
    imageFromConfig: image.found === 'config',
    expected: major.expected,
    schemas,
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
  if ('outcome' in replayed) return notRun(replayed);
  await shown?.finish();

  // 10. The schemas the run compared and did not, from the schemas the base and the head have. A
  // run in which no listed schema is in either made nothing to compare: the migrations ran, and a
  // name is misspelt or a schema is never made, so the run could not be made (exit 4), said after
  // the checklist and in the comment too
  const compared = {
    ...schemasOf(schemas, [replayed.before.snapshot.schemas, replayed.after.snapshot.schemas]),
    removed: removedSchemas({
      root,
      project,
      base: mergeBase,
      ...(options.database === undefined ? {} : { database: options.database }),
      schemas,
      shell
    })
  };
  const noneListed = noneListedRefusal({
    listed: schemas,
    compared: compared.compared,
    format,
    command: 'review',
    checklistShown: shown?.shows() === true
  });
  if (noneListed !== undefined) return notRun(noneListed);

  // 11. A migrate command that made no table, enum type or schema in the schemas compared is no
  // pass: the run could not be made (exit 4), said after the refusal of step 10, which names a
  // misspelt schema first
  const noTables = noTablesRefusal({
    replayed,
    schemas,
    options,
    startCommit: mergeBase,
    headCommit: commits.headCommit,
    headName,
    format,
    command: 'review',
    checklistShown: shown?.shows() === true
  });
  if (noTables !== undefined) return notRun(noTables);

  // 12. What the head's migrations did, judged, the dangers the file accepts among them, and the
  // record made of it. The record's base keeps the ref as typed and holds the merge base's commit,
  // and says whether either commit has git submodules, which the replay did not check out, and how
  // the run was made (`runOf`). The entries to paste name the database only when `--db` did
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
    run: runOf({
      expected: major.expected,
      replayed,
      root,
      base: mergeBase,
      head: commits.headCommit,
      shell
    }),
    schemas: compared,
    references: recordReferencesOf(
      replayed.after.snapshot.references,
      replayed.before.snapshot.references
    ),
    ...(options.database === undefined ? {} : { database: options.database })
  });

  // 13. The files asked for, only now that there is something to write; each is tried, and one that
  // can't be written is a problem naming its path, beside the files that were
  const wanted: { kind: keyof WrittenFiles; path: string; text: string }[] = [];
  // The script of the changes' SQL, made once for the comment and the summary
  const script = recordScript(record, judged.snapshots);
  const commentWith = (summary: boolean): string =>
    commentOf(
      record,
      { ...accepting, file: acceptedFile.path },
      notes,
      {
        ...(options.headBranch === undefined ? {} : { headBranch: options.headBranch }),
        ...(options.baseBranch === undefined ? {} : { baseBranch: options.baseBranch }),
        ...(options.repositoryUrl === undefined ? {} : { repositoryUrl: options.repositoryUrl })
      },
      {
        script,
        ...(options.runUrl === undefined ? {} : { runUrl: options.runUrl }),
        summary
      }
    );
  if (options.comment !== undefined) {
    wanted.push({ kind: 'comment', path: options.comment, text: commentWith(false) });
  }
  if (options.summary !== undefined) {
    wanted.push({ kind: 'summary', path: options.summary, text: commentWith(true) });
  }
  if (options.record !== undefined) {
    wanted.push({
      kind: 'record',
      path: options.record,
      text: escapedJson(recordText(record))
    });
  }
  const written: WrittenFiles = {};
  const failures: RunProblem[] = [];
  for (const { kind, path, text } of wanted) {
    const failed = writeOutput({ root, cwd }, path, text);
    if (failed === undefined) {
      written[kind] = path;
    } else {
      failures.push(failed);
    }
  }

  // 14. A write that failed ends the run with 4, as a review that could not be made, and is said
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
 * PostgreSQL with Docker itself (from `--engine-image`, the pinned image of the major chosen,
 * when left out), on a port of localhost alone with a password made for the run, and removes it
 * when the run ends, with a verdict or an error; it first removes the containers an interrupted
 * run left. The major it replays on is chosen in this order (`chooseReviewMajor`, as of 2026-11-25):
 * `--engine-version` (15 to 18); else the `version` of the config's databases the run
 * replays (all of them, or the one `--db` names), which must agree where they are set; else the
 * major of a database given in the variable; else 16. The footer says where the major came from
 * when it is not the default (the option, the config, or the variable). The image bfloo starts is
 * chosen the same way (`chooseReviewImage`, as of 2026-11-28): `--engine-image`; else the `image`
 * of the databases the run replays, which must agree where they are set; else the pinned image of
 * the major. The footer says where the image came from only when the config gave it; when the
 * variable gives a database, no image is started, and a note under the footer says the config's
 * was not used.
 * The base is the point where the head branched off `--base` (`git merge-base`), not
 * `--base`'s tip: a base that gained migrations since is not judged against what the pull request
 * never changed. The team's tool is given the address in `--url-variable` (`DATABASE_URL` when
 * left out). Each command may run `--time-limit` minutes (10 when left out, 35791 at most). The
 * structure after each is compared, the destructive and risky steps found, and the result
 * printed; `--comment` writes the pull request comment's Markdown to a file, cut to fit GitHub's
 * limit (`--run-url` is where its cut lists say the rest is), `--summary` the same text for the
 * job summary, cut only past that summary's own limit (as of 2026-11-30), and `--record` the review record's JSON (three different files).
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
 * minutes from 1 to 35791, `--engine-version` is no whole number from 15 to 18 (its value
 * echoed), the `version` of the databases the run replays are set to different majors and
 * no `--engine-version` is given, their `image` names different images and no `--engine-image`
 * is given, their `schemas` name different schemas, `--db` is no name by the config's rule or names
 * a database it doesn't cover, two of `--comment`, `--summary` and `--record` are one file, or
 * `--repository-url` or `--run-url` is no web address of the shape the comment links from: a wrong
 * call, which other options would put right;
 * 4 when the review could not be made: there is no config, or it has problems or can't be read
 * (`withoutConfig`, before anything starts; as of 2026-12-04), none of the schemas listed is in the
 * databases the replay made (`noneListedRefusal`, said after the checklist), no git repository, the
 * database's variable unusable, or unset with Docker not installed or not running or an image that
 * can't be started, a ref that names no commit or two with no commit in common, a
 * `bfloo/accepted-dangers.yaml` at the head commit that breaks a rule (read and checked before the
 * throwaway database starts or a migration runs; as of 2026-11-23; a file of more than 1 MiB is
 * such a problem), a database that
 * isn't empty, a given database another bfloo run holds the lock of (`no_database`; as of
 * 2026-11-23), a throwaway on a PostgreSQL major other than the one chosen, or a database given on
 * one bfloo has no image for (its version is read once it answers, before any command runs, and
 * kept in the record as `engine_version`; as of 2026-11-25), a command that failed or timed out, a
 * migrate command that ended with exit code 0 and made no table, enum type or schema in the
 * schemas compared at either commit (`noTablesRefusal`: `replay_failed`, so a command that does
 * nothing is no pass, said after the refusal of a run with none of the listed schemas; as of
 * 2026-11-28), or a file that can't be written (after the review is printed and the other file
 * written; with `--json`, the problem is printed instead of the record). A pipeline thus tells a
 * migration that is dangerous (1) from a tool that could not check it (4).
 *
 * A run that could not be made from the moment it has resolved the two commits (the database's
 * variable, the accepted dangers' file, the replay: the install or migrate command failing, a
 * migrate command that made no tables, none of the listed schemas found, Docker or the throwaway,
 * the database given, a time limit) also writes the comment of a review that could not run to
 * `--comment` and, the same text, to `--summary` (`notRunOutcome`, as of 2026-11-30), and no
 * record; a run that failed before (a wrong call, no config, a config with problems, no repository,
 * an unknown ref) writes none, and the Action writes its own (`action.yml`).
 *
 * The project's config is needed (as of 2026-11-28): each database of it lists the `schemas` the
 * review compares, which every snapshot of the replay reads, and the emptiness check counts the
 * tables of those schemas alone. A folder with no config, or a config it can't use, ends the run
 * as it does every command (`withoutConfig`, exit 4; the next step of no config is `bfloo init`);
 * the databases the review replays (all, or the one `--db` names) must list the same schemas, as
 * sets, else it is a wrong call naming each list; and a run in which none of the listed schemas
 * is in the base's or the head's database (the migrations ran, so the names may be misspelt)
 * could not be made, said after the replay (`noneListedRefusal`, exit 4). The record's `schemas`
 * says which schemas were compared and which were not. `--db` and the `database` of each accepted
 * danger are checked against the config's databases. The accepted dangers are read from the
 * project's folder at the head commit: the folder that holds the `bfloo/config.yaml` the review
 * read, as the gate does.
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
