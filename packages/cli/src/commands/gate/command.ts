// `bfloo gate`: in a deploy pipeline, before the team's own migrate command runs on production, the
// migrations of the commit deployed now (`--deployed`) and of the one being deployed (the head)
// replayed on a throwaway database, production read without writing, and the deploy blocked when
// production is not what the deployed commit makes or the head does something dangerous. The
// repository and the record are handled here, around the pure report (`renderGate`) and the
// checked options (`optionsOf`)

import { sameDatabase } from '@bfloo/database/connection/settings';

import { diffSnapshots } from '../../diff/compare.ts';
import { storesToken } from '../../lib/git.ts';
import { COULD_NOT_BE_MADE } from '../../output/constants.ts';
import { escapedJson, json } from '../../output/json.ts';
import type { Outcome } from '../../output/types.ts';
import { acceptedDangersOf } from '../../pipeline/accepted-dangers.ts';
import { checklistOf, stepped } from '../../pipeline/checklist.ts';
import { DATABASE_VARIABLE } from '../../pipeline/constants.ts';
import { judge, noneListedRefusal, noTablesRefusal, replayOrRefuse } from '../../pipeline/judge.ts';
import { refusal } from '../../pipeline/refusal.ts';
import { commitsOf, headNameOf, repositoryOf, throwawayOf } from '../../pipeline/repository.ts';
import { runOf } from '../../pipeline/run-facts.ts';
import { hasSubmodules } from '../../pipeline/submodules.ts';
import type { ReplayExpectation, RunProblem } from '../../pipeline/types.ts';
import { writeOutput } from '../../pipeline/write.ts';
import { formatOf } from '../../program/options.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { unknownTarget } from '../../program/unknown-target.ts';
import { withoutConfig } from '../../program/without-config.ts';
import { optionsHelp, wrongCall } from '../../program/wrong-call.ts';
import { loadConfig } from '../../project/load.ts';
import { targetsOf } from '../../project/targets.ts';
import type { FooterNotes } from '../../report/footer.ts';
import { gateRecordOf } from '../../review/gate-record.ts';
import { recordJson, recordText } from '../../review/record-json.ts';
import { recordReferencesOf } from '../../review/references.ts';
import { schemasOf } from '../../review/schemas.ts';
import { VERSION } from '../../version/version.ts';
import { compareProblem } from './compare-problem.ts';
import { countFindings } from './counting.ts';
import { gateEnvironmentOf, targetVariableProblems, withoutTarget } from './environment.ts';
import { GATE_OPTIONS, optionsOf } from './options.ts';
import { exitCodeOf, renderGate } from './report.ts';
import { checkingStep, readingStep } from './steps.ts';
import {
  checkTarget,
  readTarget,
  targetProblem,
  targetSettingsOf,
  throwawayIsTarget,
  unsupportedVersionProblem
} from './target.ts';

// `GATE`'s run: the options, the config's target, the repository and the throwaway database, the
// two commits found, the target checked, the accepted dangers read, the migrations replayed from
// the deployed commit, the target read, and the gate made and written, as a report, and the code
// the run ends with
async function run(values: OptionValues, { cwd, shell, progress }: Context): Promise<Outcome> {
  // 1. The options
  const format = formatOf(values);
  const options = optionsOf(values);
  if ('problems' in options) {
    return wrongCall(options.problems, optionsHelp('gate'), format);
  }

  // 2. The project's config, or the outcome saying why there is none, and the environment `--env`
  // names, if the config has it
  const loaded = loadConfig(cwd);
  if (loaded.found !== 'config') {
    return withoutConfig(loaded, cwd, format, COULD_NOT_BE_MADE);
  }
  const { config, root: project } = loaded;
  const chosen = targetsOf(config, { environment: options.environment });
  if ('problem' in chosen) {
    return unknownTarget(chosen, format);
  }

  // 3. How the target is reached, from the config and the variables, before anything slow runs
  const target = targetSettingsOf(config, project, options.environment, shell);
  if ('problem' in target) {
    return refusal('target_failed', [target.problem], format, 'gate');
  }
  // A variable the target is reached by is never given to a command, so naming one in
  // `--pass-env` is a wrong call, said before the target is checked or anything runs
  const passed = targetVariableProblems(options.passEnv, target.variables);
  if (passed !== undefined) {
    return wrongCall(passed.problems, passed.next, format);
  }
  // The schemas to compare: the target's database's own list, which the replay and the read of the
  // target both take. The config's rules hold that every connection names a database it lists
  const schemas = config.databases[target.database]?.schemas;
  if (schemas === undefined) {
    throw new Error(`The config lists no database '${target.database}', which the target names.`);
  }
  // The image the config gives the target's database, which bfloo starts the throwaway from when
  // `--engine-image` does not say another (as of 2026-11-28); the gate has one database, so no
  // keys can disagree
  const configuredImage = config.databases[target.database]?.image;
  const fromConfig = options.engineImage === undefined ? configuredImage : undefined;

  // 4. The git repository the folder is in, and the throwaway database's settings, which must not
  // name the target. From here on git and docker run without the target's variables
  const programShell = withoutTarget(shell, target.variables);
  const repository = repositoryOf(cwd, programShell);
  if ('problem' in repository) {
    return refusal('no_repository', [repository.problem], format, 'gate');
  }
  const { root } = repository;
  const throwaway = throwawayOf(shell, cwd);
  if ('problem' in throwaway) {
    return refusal('no_database', [throwaway.problem], format, 'gate');
  }
  // The replay runs migrations, so a throwaway given must not be the target; the address is not
  // printed. One bfloo starts is a container of its own, and never the target
  if ('settings' in throwaway && sameDatabase(throwaway.settings, target.settings)) {
    return refusal(
      'no_database',
      [throwawayIsTarget(options.environment, target.database)],
      format,
      'gate'
    );
  }

  // 5. The commit each side names: here the start is what is deployed, used as given, not a
  // merge base
  const commits = commitsOf(
    root,
    { ref: options.start, option: options.startOption },
    options.head,
    programShell
  );
  if ('problem' in commits) {
    return refusal('unknown_ref', [commits.problem], format, 'gate');
  }

  // 6. The target checked first: reached read-only, and a PostgreSQL bfloo works with. A target
  // that can't be reached, refuses the password or runs another version is said now, before the
  // throwaway database is started or a migration runs, not after minutes of replay. The checklist
  // for a person starts here, each step kept as a line
  const shown = checklistOf(format, progress);
  const checked = await stepped(shown, checkingStep(options.environment), () =>
    checkTarget(target.settings)
  );
  if ('problem' in checked) {
    await shown?.finish();
    // A version bfloo does not work with is said as that, not as a target that could not be reached
    const problem =
      checked.unsupported === true
        ? unsupportedVersionProblem(
            options.environment,
            target.database,
            target.settings,
            checked.problem.what
          )
        : targetProblem(
            'reached',
            options.environment,
            target.database,
            target.settings,
            checked.problem
          );
    return refusal('target_failed', [problem], format, 'gate', shown?.shows() === true);
  }

  // 7. The accepted dangers, read from the commit being deployed beside the target's check and
  // checked before the throwaway database starts or a migration runs; its entries are matched to
  // the findings in step 12. A file with problems ends the run, the checklist finished first
  const acceptedFile = acceptedDangersOf({
    root,
    cwd,
    project,
    commit: commits.headCommit,
    base: commits.startCommit,
    databases: Object.keys(config.databases),
    shell: programShell,
    format,
    command: 'gate',
    afterChecklist: shown?.shows() === true
  });
  if ('outcome' in acceptedFile) {
    await shown?.finish();
    return acceptedFile.outcome;
  }

  // 8. The migrations replayed from the deployed commit, each step a line of the checklist.
  // The team's commands start from a small environment (`gateEnvironmentOf`), not the shell of a
  // deploy job, which holds what deploys; it has none of the variables the target's connection
  // reads either, as a tool reading them would run the migrations on the target. bfloo's own
  // programs, docker and git, keep the rest of the process's shell. The throwaway must run the
  // major the target runs (`checked.major`, as of 2026-11-25) and be in the encoding its database
  // is in (`checked.encoding`, as of 2026-12-11), so that a text constant is stored as the same
  // bytes. The head is named as the report names it. Whether the checkout stores a token is asked
  // before a command of the team's runs, so none has changed what git answers
  const tokenStored = storesToken(root, programShell);
  const headName = headNameOf(root, options.head, programShell);
  const { environment, given } = gateEnvironmentOf({
    shell,
    passEnv: options.passEnv,
    targetVariables: target.variables,
    ...(options.urlVariable === undefined ? {} : { urlVariable: options.urlVariable })
  });
  const expected: ReplayExpectation = {
    major: checked.major,
    because: {
      found: 'database',
      environment: options.environment,
      encoding: checked.encoding
    }
  };
  const replayed = await replayOrRefuse({
    options: fromConfig === undefined ? options : { ...options, engineImage: fromConfig },
    imageFromConfig: fromConfig !== undefined,
    expected,
    schemas,
    repo: root,
    startCommit: commits.startCommit,
    headCommit: commits.headCommit,
    headName,
    shell: programShell,
    environment,
    given,
    throwaway,
    shown,
    format,
    command: 'gate',
    display: true
  });
  if ('outcome' in replayed) return replayed.outcome;

  // 9. The target's structure, read without writing. The checklist goes on to the count of the
  // rows (step 13, as of 2026-12-10), so each end of the run before it finishes the checklist first
  const read = await stepped(shown, readingStep(options.environment), () =>
    readTarget(target.settings, schemas)
  );
  if ('problem' in read) {
    await shown?.finish();
    return refusal(
      'target_failed',
      [targetProblem('read', options.environment, target.database, target.settings, read.problem)],
      format,
      'gate',
      shown?.shows() === true
    );
  }

  // 10. The schemas the run compared and did not, from the schemas the deployed commit's database,
  // the head's and the target have. A run in which no listed schema is in any of them made nothing
  // to compare: the migrations ran, so a name is misspelt or a schema is never made, and the gate
  // could not be made (exit 4, as for any problem of the config)
  const compared = schemasOf(schemas, [
    replayed.before.snapshot.schemas,
    replayed.after.snapshot.schemas,
    read.snapshot.schemas
  ]);
  const noneListed = noneListedRefusal({
    listed: schemas,
    compared: compared.compared,
    format,
    command: 'gate',
    checklistShown: shown?.shows() === true
  });
  if (noneListed !== undefined) {
    await shown?.finish();
    return noneListed.outcome;
  }

  // 11. A migrate command that made no table, enum type or schema in the schemas compared is no
  // pass: the run could not be made (exit 4). It is said here, after the target is read and the
  // refusal of step 10, so a target that has a listed schema is not shown as all drift against a
  // command that did nothing
  const noTables = noTablesRefusal({
    replayed,
    schemas,
    options,
    startCommit: commits.startCommit,
    headCommit: commits.headCommit,
    headName,
    given,
    format,
    command: 'gate',
    checklistShown: shown?.shows() === true
  });
  if (noTables !== undefined) {
    await shown?.finish();
    return noTables.outcome;
  }

  // 12. The drift, by name as two databases are told apart, and what the head's migrations do, the
  // dangers the file accepts among them for the target's database; the record's deployed is the
  // commit deployed, as typed. A definition either database holds that the comparison cannot read
  // ends the run here (exit 4), never as drift or as none (as of 2026-12-10). The gate judges the
  // net change of every pull request since the deploy, so it matches a type change by its final
  // type (`matching`). The entries to paste name the database only when the config has several
  const found = diffSnapshots(replayed.before.snapshot, read.snapshot, { sameDatabase: false });
  if ('problem' in found) {
    return refusal(
      'compare_failed',
      [
        compareProblem(
          found.problem,
          { replay: replayed.before.snapshot, target: read.snapshot },
          options.environment
        )
      ],
      format,
      'gate',
      shown?.shows() === true
    );
  }
  const drift = found.changes;
  const { accepting, ...judged } = judge({
    replayed,
    file: acceptedFile,
    database: target.database,
    ...(Object.keys(config.databases).length > 1 ? { entryDatabase: target.database } : {}),
    matching: 'final_type'
  });

  // 13. The rows the findings name, counted on the target as the last line of the checklist, which
  // is finished after it. `--no-rows` asks nothing, and a target that has drifted is counted not
  // at all, as the findings name the deployed commit's tables and columns: neither connects. A
  // count never changes the outcome or the exit code, which the record makes from the findings
  // and the drift alone (`gateRecordOf`)
  const counted = await countFindings({
    shown,
    environment: options.environment,
    settings: target.settings,
    findings: judged.findings,
    changes: judged.changes,
    deployed: replayed.before.snapshot,
    head: replayed.after.snapshot,
    drifted: drift.length > 0,
    noRows: options.noRows,
    limitSeconds: options.rowsTimeLimit
  });
  await shown?.finish();

  // 14. The gate's record
  const record = gateRecordOf({
    version: VERSION,
    deployed: { ref: options.start, commit: commits.startCommit },
    head: { ref: options.head, commit: commits.headCommit },
    ...judged,
    submodules: hasSubmodules(root, [commits.startCommit, commits.headCommit], programShell),
    run: runOf({
      expected,
      replayed,
      root,
      base: commits.startCommit,
      head: commits.headCommit,
      shell: programShell
    }),
    schemas: compared,
    references: recordReferencesOf(replayed.after.snapshot.references),
    database: target.database,
    targetLeftOut: read.snapshot.leftOut,
    drift,
    acceptDanger: options.acceptDanger,
    environment: options.environment,
    rows: counted.rows
  });

  // 15. The record, if asked for, only now that there is something to write
  const failures: RunProblem[] = [];
  let written: string | undefined;
  if (options.record !== undefined) {
    const failed = writeOutput({ root, cwd }, options.record, escapedJson(recordText(record)));
    if (failed === undefined) {
      written = options.record;
    } else {
      failures.push(failed);
    }
  }

  // 16. A write that failed ends the run with 4, as a gate that could not be made, and is said
  // (as a `--json` document, instead of the record, with --json); else the report or the record,
  // and the code: 1 when it blocked. The report shows the branch's name for a head given as
  // `HEAD`; the record keeps the ref as typed. A `version` the config gives the target's
  // database that differs from the major the target runs is said in one line under the report's
  // footer: the gate replayed on the target's, as always (as of 2026-11-25). A run given
  // `--no-rows` says so in the footer, and the report gets the words of the counts that failed
  const configured = config.databases[target.database]?.version;
  const majorNote =
    configured === undefined || configured === checked.major
      ? undefined
      : {
          configured,
          running: checked.major,
          database: target.database,
          environment: options.environment
        };
  // The footer says the image only when the config gave it and bfloo started the throwaway from
  // it; when a database was given, no image started, and a note says the config's was not used
  const imageNotes: FooterNotes = {
    ...(fromConfig === undefined
      ? {}
      : 'start' in throwaway
        ? { image: fromConfig }
        : {
            imageNotUsed: {
              image: fromConfig,
              databases: [target.database],
              variable: DATABASE_VARIABLE
            }
          }),
    ...(options.noRows ? { rowsNotRead: true as const } : {}),
    ...(tokenStored ? { tokenStored: true as const } : {}),
    // The footer says the encoding the replay ran in unless it is the usual one (as of 2026-12-11)
    encoding: replayed.encoding
  };
  const unwritten =
    failures.length === 0
      ? undefined
      : refusal('write_failed', failures, format, 'gate', shown?.shows() === true);
  if (unwritten !== undefined && format === 'json') return unwritten;
  return {
    exitCode: unwritten?.exitCode ?? exitCodeOf(record),
    stdout:
      format === 'json'
        ? json(recordJson(record))
        : renderGate(record, written, headName, accepting, majorNote, imageNotes, counted),
    stderr: unwritten?.stderr ?? []
  };
}

/**
 * `bfloo gate`: in the deploy pipeline, before the team's own migrate command runs on a target,
 * checks that the target is what the commit deployed now makes, and that the commit being
 * deployed does nothing dangerous. The team's migrate command (`--migrate`, after `--install` if
 * given) runs in a checkout of `--deployed`, the commit deployed to the target now, used as given
 * (not a merge base), and then of `--head` (`HEAD` when left out) on one empty throwaway
 * PostgreSQL database, whose address is in `BFLOO_REPLAY_DATABASE_URL` (as for `bfloo review`,
 * which replays from where the head branched off its base instead). With no address, bfloo
 * starts a throwaway PostgreSQL with Docker itself (from `--engine-image`, the pinned image of
 * the target's major when left out) and removes it when the run ends (an interrupted run leaves it
 * to the next one, as of 2026-12-04). The target is the one database of the environment
 * `--env` names in `bfloo/config.yaml`, read as `bfloo ping` reads one, in a transaction that can
 * change nothing; an environment with several databases is refused, as the gate checks one per
 * run. The target is reached first (as of 2026-11-20): one that can't be reached, refuses the
 * password or is not PostgreSQL 15 to 18 (as of 2026-11-25) ends the run with 4 before the
 * throwaway is started or a migration runs; its structure is read after the replay, in a
 * transaction of its own. On a terminal, each step is a line of a checklist on stderr as it
 * finishes (`Checked production`, the throwaway started, the migrations at each commit,
 * `Read production`, and, when there are rows to count, `Counted rows in production`). It keeps no
 * history and writes nothing to the target. The throwaway must be
 * another database than the target: a run whose two addresses name the same host, port and
 * database is refused before anything runs (a best effort, as `localhost` and `127.0.0.1`, or an
 * alias, look different).
 *
 * The gate compares the schemas the config lists for its target's database (`schemas`, as of
 * 2026-11-28), in the replay and in the read of the target, so a schema the platform keeps
 * (Supabase's `auth`) is never drift; a listed schema the target has and the migrations never
 * make is. The record's `schemas` says which schemas were compared and which were not. A run in
 * which none of the listed schemas is in the deployed commit's database, the head's or the
 * target is refused after the target is read, as a problem of the config (exit 4); then a run whose
 * migrate command made no table, enum type or schema in the schemas listed
 * (`madeNothingToCompare`), as one that could not be made.
 *
 * **The rows** (as of 2026-12-10): unless `--no-rows` is given, the gate counts on the target the
 * rows its findings name (`countFindings`: the NULLs a `NOT NULL` would fail on, the rows of a
 * table a new `NOT NULL` column is added to, or the rows that share a value of a new unique key,
 * as of 2026-12-11), after the target is read and the findings are
 * judged. It counts in read-only transactions that give way to any session that waits on them, in
 * at most `--rows-time-limit` seconds (60 when left out), and counts nothing on a target that has
 * drifted (each count is `drift`). Each finding of the record gets `rows`, the number or the
 * reason there is none (`NotCountedReason`), and a count that failed has its words in the text
 * alone. A count never changes the outcome or the exit code.
 *
 * The throwaway bfloo starts is from `--engine-image`, else the `image` the config gives the
 * target's database, else the pinned image of the target's major (as of 2026-11-28). The footer
 * says the image only when the config gave it; with a database given in the variable, no image
 * starts, and a note under the footer says the config's was not used.
 *
 * The gate takes no `--engine-version`: its target decides the major it replays on. A
 * `version` the config gives the target's database that differs from the target's major
 * changes nothing but one dim `•` line under the footer saying so (as of 2026-11-25).
 *
 * The team's commands start from a small environment, not the deploy job's shell, which holds
 * what deploys (as of 2026-11-23): `PATH`, `HOME`, `USER`, `SHELL`, `LANG`, every `LC_*`, `TZ`,
 * `TMPDIR`, `TERM` and `CI`, each when the shell has it (`GATE_ENVIRONMENT`); then the variables
 * `--pass-env` names (names separated by commas, each a wrong call when empty, not a name, a
 * libpq variable, or one the target's connection reads, which the gate says once the config is
 * read); then the throwaway's address, in `--url-variable`, which nothing overrides
 * (`gateEnvironmentOf`). So a tool that reads the target's variables (Rails or Django settings
 * reading `DB_HOST`, say) finds no way to production and fails instead of migrating it, and an
 * install script or the migration tool runs with none of the deploy's secrets unless they are
 * named. A command that fails says what it had, the names alone (`environment`). bfloo's own
 * programs, docker and git, run with the process's shell less the target's variables
 * (`withoutTarget`), each from the place it was found before the first command ran
 * (`programPath`, both as of 2026-12-24). bfloo can't strip a file: a tool that reads its own
 * `.env` file itself (dotenv) could still find a production address there, so production addresses
 * belong out of the files the deploy job's checkout holds (as of 2026-11-12). Nor can it keep a
 * command from what else the machine of the job holds, as both run as one user: the manual gives
 * the gate a job of its own, whose only secret is a read-only address (`manual/cli/gate.md`), and
 * the footer warns of a checkout that stores a git token (`storesToken`). `bfloo review` gives its
 * commands the whole shell instead, less libpq's variables.
 *
 * The gate is `blocked` when the target differs from what the deployed commit makes (drift, by
 * name, ignoring the tables both leave out), which nothing lets through, or when the head's
 * migrations have a danger finding that neither way accepts (as of 2026-11-23). An entry of the
 * project's `bfloo/accepted-dangers.yaml` at the commit being deployed accepts it when it names
 * the same code, object and facts and no `database` or the target's (the database of the
 * environment), except that a type change is accepted by its final type alone: an entry of the
 * same code, `schema`, `table`, `column` and `to` accepts it whatever its `from` (the keys the
 * gate does not compare are `FINAL_TYPE_UNCOMPARED`), as the gate judges the net change from the
 * commit deployed to the head, across every pull request merged since, and the entry of a pull
 * request that changed the type from a type between says that type. An entry that matches
 * exactly wins over one that matches by its final type, and the text and the record say which
 * matched (the finding's `accepted`, `match`; as of 2026-11-23).
 * `--accept-danger` accepts the dangers the file does not. That switch is meant to be set only in
 * a job a person approved, such as a GitHub environment with required reviewers; the approval is
 * GitHub's. Each accepted danger says which way in the text and the record (the
 * finding's `accepted`), and an entry the commit deployed already holds (same code, database and
 * keys) is told as earlier. Warnings and notes are shown and never block. `--record` writes the
 * gate record's JSON to a file.
 *
 * Exit code 0 when the gate passes; 1 when it blocks (drift, or a danger finding not accepted), and
 * for that alone; 2 when `--env`, `--deployed` or `--migrate` is left out, `--base` is given (a
 * gate takes `--deployed`; `misnamed` says so), `--time-limit` is no whole number of minutes from 1
 * to 35791, `--rows-time-limit` is no whole number of seconds from 1 to 3600 or is given with
 * `--no-rows` (as of 2026-12-10), `--pass-env` holds an empty list, an empty name, a name that is
 * no variable's or a libpq variable's (as of 2026-11-23), or `--env` names an environment the
 * config doesn't have, or `--pass-env` names a variable the target's connection reads; 4 when the
 * gate could not be made: no project or a config with problems, none of the schemas the target's
 * database lists in any database the run read (the migrations ran), the target not set up here,
 * unusable, unreachable, refused or not PostgreSQL 15 to 18, no git repository, the throwaway
 * database's variable unusable (or naming the target), or unset with Docker not installed or not
 * running or an image that can't be started, a ref that names no commit, a
 * `bfloo/accepted-dangers.yaml` in the project's folder at the commit being deployed that breaks a
 * rule (read and checked after the target and before the throwaway database starts or a migration
 * runs; as of 2026-11-23; a file of more than 1 MiB is such a problem), a database that isn't
 * empty, a given database another bfloo run holds the lock of (`no_database`; as of 2026-11-23), a
 * throwaway on a PostgreSQL major other than the target's (read once it answers, before any command
 * runs, and kept in the record as `engine_version`; as of 2026-11-25), a command that failed or
 * timed out, a migrate command that ended with exit code 0 and made no table, enum type or schema
 * in the schemas compared at either commit (`noTablesRefusal`, after the target is read and after
 * the refusal of a run with none of the listed schemas, so a target that holds a listed schema is
 * never drift against a command that did nothing; as of 2026-11-28), or a record that can't be
 * written (after the report is printed; with `--json`, the problem is printed instead of the
 * record). A pipeline thus tells a deploy that is blocked (1) from a tool that could not check it
 * (4).
 *
 * `--json` prints the gate record as one line of JSON instead of the text, with the same exit
 * codes, and `--record` writes the same document: every key in snake_case (`recordJson`); a
 * gate that could not be made is a `--json` problem (`JsonProblem`) instead.
 */
export const GATE: Command = {
  summary: 'block a deploy to a database that has drifted, or a dangerous change',
  examples: [
    'bfloo gate --env production --deployed v1.4.0 --migrate "npx drizzle-kit migrate"',
    'bfloo gate --env production --deployed v1.4.0 --migrate "npx drizzle-kit migrate" --pass-env NPM_TOKEN',
    'bfloo gate --env production --deployed v1.4.0 --migrate "npx drizzle-kit migrate" --accept-danger'
  ],
  exitCodes: [
    [0, 'passed'],
    [1, 'blocked'],
    [2, 'a wrong call'],
    [4, 'could not be made']
  ],
  options: GATE_OPTIONS,
  // `--base` is the review's option: a call that gives it to a gate is told what a gate calls it
  misnamed: { base: 'deployed' },
  run
};
