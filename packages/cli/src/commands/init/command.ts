// `bfloo init`: a project's first config, from the database address it already sets, never a
// value: where a project may start, the guess, git asked, the questions on a terminal, the config
// written whole, its `.env` files kept out of git, and the report, whose words are the report's

import { asCommand, asName, asPath, asTyped, plain, say, type Words } from '@bfloo/words';

import { firstConfig } from '../../config/first.ts';
import { readConfig } from '../../config/read.ts';
import { nameProblem } from '../../config/schema/mappings.ts';
import { variablesIn } from '../../config/schema/values.ts';
import { writeConfig } from '../../config/write.ts';
import { withFullStop } from '../../lib/utils/english.ts';
import { errorBlock } from '../../output/error-block.ts';
import { json, type JsonProblem, problemsJson } from '../../output/json.ts';
import { hung } from '../../output/layout.ts';
import { mark } from '../../output/spans.ts';
import type { ExitCode, Outcome } from '../../output/types.ts';
import { formatOf, JSON_OPTION } from '../../program/options.ts';
import type { Command, Context, Format, OptionValues } from '../../program/types.ts';
import { type CallProblem, optionsHelp, wrongCall } from '../../program/wrong-call.ts';
import { CONFIG_FILE } from '../../project/constants.ts';
import { envFilesAbove, startPlace, writeNewConfig } from '../../project/create.ts';
import { configOf, projectFolder, shownPath } from '../../project/find.ts';
import { ignoreFiles, ignoreStatus } from '../../project/gitignore.ts';
import { ENV_FILE, GUESSED_ENV_FILES } from '../../variables/constants.ts';
import { readEnvFiles } from '../../variables/env-files.ts';
import {
  fallbackFile,
  fallbackVariable,
  type FoundConnection,
  guessConnections
} from '../../variables/guess.ts';
import { DEFAULT_ENVIRONMENT, SUGGESTED_SCHEMAS } from './constants.ts';
import { databaseNamedAfter } from './database-name.ts';
import { askSchemas, askVariable, askWhichGuess, confirmPlan, withVariable } from './questions.ts';
import {
  type Ending,
  existsRefusal,
  initJson,
  insideRefusal,
  type Refusal,
  renderInit
} from './report.ts';
import type { Elsewhere, FileGit, Found, GitPlan, Plan } from './types.ts';

// What the shell is told when `--dir` starts with a `~` it didn't expand, as in `--dir=~/shop`
const TILDE_HINT = "The shell didn't expand '~' here: write the folder's path in full.";

// `INIT`'s run: the steps below, each refusal said in the form asked for
async function run(values: OptionValues, { cwd, shell, ask }: Context): Promise<Outcome> {
  // 1. The options: the names by the config's rule, and a folder named when `--dir` is given
  const format = formatOf(values);
  const option = (name: string) => (typeof values[name] === 'string' ? values[name] : undefined);
  const database = option('db');
  const environment = option('env');
  const dir = option('dir');
  for (const [flag, name] of [
    ['--db', database],
    ['--env', environment]
  ] as const) {
    const problem = name === undefined ? undefined : nameProblem(name);
    if (name !== undefined && problem !== undefined) {
      // The name refused, or its being empty, and the rule it breaks as a field
      const summary =
        name === ''
          ? say`${asCommand(flag)} needs a name`
          : say`${asCommand(flag)} ${asTyped(asName(name))} isn't a name bfloo takes`;
      return wrongOption(summary, format, { field: { label: 'rule', value: [problem] } });
    }
  }
  if (dir === '') {
    return wrongOption(say`${asCommand('--dir')} needs a folder's path`, format);
  }

  // 2. Where the project starts: a folder in no project, by its real path; a wrong `--dir` is a
  // wrong call, a project here or above a refusal naming it
  const place = startPlace(cwd, dir);
  switch (place.found) {
    case 'missing':
      return wrongOption(
        say`${asCommand('--dir')} ${asTyped(asPath(dir ?? ''))} names no folder`,
        format,
        dir?.startsWith('~') === true ? { field: { label: 'hint', value: [TILDE_HINT] } } : {}
      );
    case 'not_folder':
      return wrongOption(
        say`${asCommand('--dir')} ${asTyped(asPath(dir ?? ''))} names a file, not a folder`,
        format
      );
    case 'in_git_folder':
      return wrongOption(say`That folder is inside ${asPath('.git')}, git's own`, format, {
        next: say`Start the project in the repository's folder.`
      });
    case 'exists': {
      const config = shownPath(cwd, place.file);
      return refused('project_exists', existsRefusal(config), format, config);
    }
    case 'inside': {
      const config = shownPath(cwd, place.file);
      const folder = shownPath(cwd, projectFolder(place.file));
      return refused('inside_project', insideRefusal(folder, config), format, config);
    }
    case 'unreadable':
      return refused('unreadable', failure(place.message), format);
  }
  const { root } = place;

  // 3. The guess, from the project's `.env` files and the shell
  const files = readEnvFiles(root, GUESSED_ENV_FILES);
  const guessed = guessConnections(files, shell);

  // 4. Which guess: asked when several hold different addresses and a person can answer; the
  // likeliest otherwise, the others named in the report
  const asking = format === 'text' && values.yes !== true ? ask : undefined;
  const choosing = asking !== undefined && guessed.guesses.length > 1;
  let picked = 0;
  if (choosing) {
    const answer = await askWhichGuess(guessed.guesses.map(foundOf), asking);
    if ('problem' in answer) {
      return nothingWritten(true);
    }
    picked = answer.answer;
  }
  const chosen = guessed.guesses[picked];

  // 5. The connection and its files: the guess's; with none, the fallback variable, in
  // `.env.local` when `.env` is a folder or committed, so no password lands in git
  const envStatus = chosen === undefined ? ignoreStatus(root, ENV_FILE, shell) : undefined;
  const fallback = fallbackFile(files, envStatus?.found === 'repository' && envStatus.tracked);
  const variable = fallbackVariable(guessed.passedOver);
  const connection = chosen?.connection ?? { url: { env: variable } };
  const listed = chosen?.files ?? [fallback.file];

  // 6. Git asked of those files and the config, changing nothing, and, with no address found,
  // the files above up to the repository's root looked in for a hint
  const leaveGitignore = values['no-gitignore'] === true;
  const git = previewGit(root, listed, shell, leaveGitignore);
  const elsewhere =
    chosen === undefined && git.repository !== undefined
      ? elsewhereAbove(root, git.repository, variable)
      : [];

  // 7. The plan: what was chosen, and every note the report shows about what was found
  let plan: Plan = {
    root,
    where: shownPath(cwd, root),
    config: shownPath(cwd, configOf(root)),
    database: database ?? databaseNamedAfter(root),
    schemas: [...SUGGESTED_SCHEMAS],
    schemasAsked: false,
    environment: environment ?? DEFAULT_ENVIRONMENT,
    connection,
    source: chosen === undefined ? 'none' : chosen.files.length === 0 ? 'shell' : 'files',
    found: { variables: unique(variablesIn(connection)), files: listed },
    alsoSet: (chosen?.alsoSet ?? []).map(foundOf),
    alternatives: choosing ? [] : guessed.guesses.filter((_, at) => at !== picked).map(foundOf),
    passedOver: guessed.passedOver,
    unreadable: guessed.unreadable,
    elsewhere,
    ...(chosen === undefined && fallback.envPassedOver !== undefined
      ? { envPassedOver: fallback.envPassedOver }
      : {}),
    leaveGitignore,
    git: git.plan
  };

  // 8. With none found and a person to answer, the variable asked, the notes shown above it
  const askingVariable = asking !== undefined && chosen === undefined;
  if (askingVariable) {
    const answer = await askVariable(plan, asking);
    if ('problem' in answer) {
      return nothingWritten(true);
    }
    plan = withVariable(plan, answer.answer);
  }

  // 9. With a person to answer, which schemas to compare; otherwise the suggested list stands,
  // and the report says it is a starting point
  if (asking !== undefined) {
    const answer = await askSchemas(asking);
    if ('problem' in answer) {
      return nothingWritten(true);
    }
    plan = { ...plan, schemas: answer.answer, schemasAsked: true };
  }

  // 10. The plan shown and confirmed, edited on `e`; never for a dry run, which writes nothing
  const dryRun = values['dry-run'] === true;
  const confirming = asking !== undefined && !dryRun;
  if (confirming) {
    const given = { database: database !== undefined, environment: environment !== undefined };
    const confirmed = await confirmPlan(plan, given, asking, askingVariable);
    if (confirmed.found !== 'confirmed') {
      return nothingWritten(confirmed.found === 'unanswered');
    }
    plan = confirmed.plan;
  }

  // 11. The config's text, which the reader must take back as the same config: one it refuses is
  // a bug in bfloo, never the person's
  const text = writeConfig(
    firstConfig({
      database: plan.database,
      schemas: plan.schemas,
      environment: plan.environment,
      connection: plan.connection,
      files: plan.found.files
    })
  );
  const read = readConfig(text);
  if ('problems' in read) {
    throw new Error(
      `bfloo init built a config its own reader refuses: ${plain(read.problems[0]?.message ?? [])}`
    );
  }

  // 12. A dry run ends here, what would be written shown, nothing written
  if (dryRun) {
    return report(plan, { written: false, confirmed: false, text }, format);
  }

  // 13. The config, written whole, or refused with nothing left behind
  const written = writeNewConfig(root, text);
  if (written.found === 'exists') {
    return refused('project_exists', existsRefusal(plan.config), format, plan.config);
  }
  if (written.found === 'failed') {
    return refused('write_failed', failure(written.message), format);
  }

  // 14. The `.env` files kept out of git, each checked again once its line is added
  plan = { ...plan, git: leaveGitignore ? plan.git : applyGit(root, plan.git, shell) };
  return report(plan, { written: true, confirmed: confirming, text }, format);
}

/**
 * `bfloo init`: starts a project, its first `bfloo/config.yaml` written from the database address
 * the project already sets (`guessConnections`): in `.env.local`, `.env.development`, `.env` or
 * the shell, as `DATABASE_URL`, `POSTGRES_URL` or their parts, never a value. One database and one
 * environment, named after the project's folder (`databaseNamedAfter`) and `local` unless `--db`
 * and `--env` say otherwise; the `.env` files it lists added to the project's `.gitignore` where
 * git doesn't keep them out already, a file git tracks left as it is, with what to do. The
 * database is written with the schemas to compare, `shop: { schemas: [public] }`: asked on a
 * terminal, `public` otherwise, said in the report to be a starting point to check, as init
 * never connects to read them.
 *
 * **Where:** the folder bfloo runs in, or `--dir`'s, by its real path; refused when it is in a
 * project, its own or one above, which a new project would hide.
 *
 * **Questions**, only on a terminal outside CI, never with `--yes` or `--json`: which address,
 * when several differ; the variable, when none was found; the schemas to compare; then "Write
 * it?", `e` to edit the names and the schemas (always offered, as no option gives the schemas),
 * answered only once the plan shows. A dry run asks only the first three. Elsewhere the likeliest
 * is taken, the others named, and `public` is the schemas.
 *
 * **Exit code** 0 when written, or shown with `--dry-run`; 1 when a project is here or above, a
 * folder or the config can't be read or written, the person says no or the input ends, or the
 * `.gitignore` step fails once the config is written (git can't answer, unless `--no-gitignore`;
 * the line can't be added; or git still doesn't keep the file out), the config kept; 2 for a name
 * that breaks the rule, a `--dir` that isn't a folder, or one inside `.git`.
 *
 * `--json` gives the facts as one line of JSON on stdout (`initJson`), and a refusal as a `--json`
 * problem, with the same exit codes. `--dry-run` writes nothing, and shows the file's text.
 */
export const INIT: Command = {
  summary: "start a project's config from the database address it already sets",
  examples: ['bfloo init', 'bfloo init --dry-run --yes'],
  exitCodes: [
    [0, 'written'],
    [1, 'refused or failed'],
    [2, 'a wrong call']
  ],
  options: {
    dir: { type: 'string', value: 'folder', description: 'Start the project in this folder' },
    db: {
      type: 'string',
      value: 'name',
      description: "The database's name; the project folder's name when left out"
    },
    env: { type: 'string', value: 'name', description: "The environment's name, local by default" },
    yes: { type: 'boolean', short: 'y', description: 'Take the guesses without asking' },
    'no-gitignore': { type: 'boolean', description: say`Leave ${asPath('.gitignore')} alone` },
    'dry-run': { type: 'boolean', description: 'Show what would be written, and write nothing' },
    json: JSON_OPTION
  },
  run
};

// A found connection by its variables, each once, and its files
function foundOf({ connection, files }: FoundConnection): Found {
  return { variables: unique(variablesIn(connection)), files };
}

// Names, each once, in the order first written
function unique(names: readonly string[]): string[] {
  return [...new Set(names)];
}

// Asks git about each `.env` file the config lists, and the config itself, changing nothing: the
// git plan, each file to be added or left by what git says, and the repository's root
function previewGit(
  root: string,
  files: readonly string[],
  env: Context['shell'],
  leave: boolean
): { plan: GitPlan; repository?: string } {
  // 1. The repository, from what git says of the first file: none, no git, or no answer
  const statuses = files.map((file) => ({ file, status: ignoreStatus(root, file, env) }));
  const first = statuses[0]?.status ?? ignoreStatus(root, CONFIG_FILE, env);
  if (first.found !== 'repository') {
    return { plan: first };
  }

  // 2. Each file: tracked, kept out everywhere, or to be added (or left, with --no-gitignore)
  const planned = statuses.map(({ file, status }): FileGit => {
    if (status.found !== 'repository') {
      const message = status.found === 'unreadable' ? status.message : status.found;
      return { file, status: 'failed', message: [`${message}.`] };
    }
    if (status.tracked) {
      return { file, status: 'tracked' };
    }
    return { file, status: status.ignored === 'everywhere' ? 'ignored' : leave ? 'left' : 'add' };
  });

  // 3. The config itself, which a rule could keep out of git
  const config = ignoreStatus(root, CONFIG_FILE, env);
  const configIgnoredBy =
    config.found === 'repository' && config.ignored !== 'no' ? config.rule : undefined;
  return {
    plan: {
      found: 'repository',
      files: planned,
      created: false,
      ...(configIgnoredBy === undefined ? {} : { configIgnoredBy })
    },
    repository: first.repository
  };
}

// Adds the files planned to the `.gitignore`, then asks git again of each: kept out now, or failed
function applyGit(root: string, git: GitPlan, env: Context['shell']): GitPlan {
  // 1. Nothing to add: the plan as it is
  if (git.found !== 'repository') {
    return git;
  }
  const adding = git.files.filter(({ status }) => status === 'add').map(({ file }) => file);
  if (adding.length === 0) {
    return git;
  }

  // 2. The lines added, or every one failed with why
  const edit = ignoreFiles(root, adding);
  if ('problem' in edit) {
    return {
      ...git,
      files: git.files.map((each) =>
        each.status === 'add' ? { ...each, status: 'failed', message: edit.problem } : each
      )
    };
  }

  // 3. Each asked again: git keeping it out everywhere now, or a rule taking it back
  return {
    ...git,
    created: edit.created,
    files: git.files.map((each): FileGit => {
      if (each.status !== 'add') {
        return each;
      }
      const now = ignoreStatus(root, each.file, env);
      return now.found === 'repository' && now.ignored === 'everywhere'
        ? { ...each, status: 'added' }
        : { ...each, status: 'failed', message: ["git still doesn't, after its line was added."] };
    })
  };
}

// The `.env` files above the project, up to the repository's root, that set an address, the
// same address under other names included: names and files only, for a hint; those that set the
// variable the config reads first
function elsewhereAbove(root: string, repository: string, variable: string): Elsewhere[] {
  // 1. Every connection found above, folded ones too, a file each
  const above = readEnvFiles(root, envFilesAbove(root, repository, GUESSED_ENV_FILES));
  const found = guessConnections(above, {}).guesses.flatMap((guess) =>
    [guess, ...guess.alsoSet].flatMap(({ connection, files }) =>
      files.map((file) => ({ file, variables: unique(variablesIn(connection)) }))
    )
  );

  // 2. Those that set the config's variable first, as a person following the hint can then list
  // the file and nothing else
  const reads = (each: Elsewhere) => each.variables.includes(variable);
  return [...found.filter(reads), ...found.filter((each) => !reads(each))];
}

// The code a run that wrote, or would write, the config ends with: 1 when git couldn't answer
// (unless the `.gitignore` is left alone anyway) or a file couldn't be kept out, 0 otherwise
function exitCodeOf(plan: Plan): ExitCode {
  const { git } = plan;
  const failed =
    (git.found === 'unreadable' && !plan.leaveGitignore) ||
    (git.found === 'repository' && git.files.some(({ status }) => status === 'failed'));
  return failed ? 1 : 0;
}

// The report, in the form asked for, and the code the run ends with
function report(plan: Plan, ending: Ending, format: Format): Outcome {
  return {
    exitCode: exitCodeOf(plan),
    stdout: format === 'json' ? json(initJson(plan, ending)) : renderInit(plan, ending),
    stderr: []
  };
}

// A wrong call, exit code 2: an error on stderr, or a `--json` problem. What more there is to
// know is a labelled field, and a sentence of the problem's message; the next step is where the
// options are listed, unless the problem has a step of its own, which the message then ends with
function wrongOption(
  summary: Words,
  format: Format,
  more: { field?: { label: string; value: Words }; next?: Words } = {}
): Outcome {
  // 1. The message: the summary, then the field's value or the problem's own step
  const { field, next } = more;
  const after = [field?.value, next].flatMap((words) =>
    words === undefined ? [] : [plain(words)]
  );
  const problem: CallProblem = {
    summary,
    ...(field === undefined ? {} : { fields: [field] }),
    ...(after.length === 0
      ? {}
      : { messages: [[withFullStop(plain(summary)), ...after].join(' ')] })
  };

  // 2. Said with the problem's step, or where the options are listed
  return wrongCall([problem], next ?? optionsHelp('init'), format);
}

// A refusal that is one sentence, with nothing more to say
function failure(summary: Words): Refusal {
  return { text: errorBlock({ summary }), message: withFullStop(plain(summary)) };
}

// A refusal, exit code 1: on stderr as text, or as a `--json` problem with the config it names
function refused(
  kind: JsonProblem['kind'],
  refusal: Refusal,
  format: Format,
  file?: string
): Outcome {
  return format === 'json'
    ? {
        exitCode: 1,
        stdout: problemsJson([
          { kind, message: refusal.message, ...(file === undefined ? {} : { file }) }
        ]),
        stderr: []
      }
    : { exitCode: 1, stdout: [], stderr: refusal.text };
}

// The person said no, or no answer came, exit code 1 and nothing written: a choice, so a `–` line
// and no error; never with `--json`, which asks nothing
function nothingWritten(unanswered: boolean): Outcome {
  const why = unanswered ? 'no answer came' : 'you answered no';
  return {
    exitCode: 1,
    stdout: [],
    stderr: [hung([mark('skip'), ' '], say`Nothing written: ${why}`)]
  };
}
