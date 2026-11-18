// What `bfloo init` shows, pure: the plan above its question, the summary once written (or what
// would be, with `--dry-run`), the refusals' words, and the same facts as `--json` data. The unit
// specs check each whole

import { markSlot } from '@bfloo/terminal';
import {
  asCommand,
  asKey,
  asPath,
  asVariable,
  joinedWords,
  plain,
  say,
  sentence,
  type Word,
  type Words
} from '@bfloo/words';

import { CONFIG_DOCS } from '../../config/constants.ts';
import { columnLine, hung, verbatim } from '../../output/layout.ts';
import type { Line, Text } from '../../output/types.ts';
import {
  ENV_FILE,
  GUESSED_ENV_FILES,
  LOCAL_ENV_FILE,
  SUPPORTED_MAJOR
} from '../../variables/constants.ts';
import { NEXT_COMMANDS, PLACEHOLDER_ADDRESS } from './constants.ts';
import type { FileGit, Found, Plan } from './types.ts';

/**
 * How a run ends, for its summary: written, or shown with `--dry-run`, with the file's text; and
 * whether the person confirmed the plan, which was shown to them then, so the summary needn't
 * show it again.
 */
export interface Ending {
  /** Whether the config was written: `false` with `--dry-run`. */
  written: boolean;
  /** Whether the person saw the plan and confirmed it. */
  confirmed: boolean;
  /** The config's text, shown with `--dry-run`. */
  text: string;
}

// A note's mark, as the spinner's marks are: something done, something to know, a failure, or
// something left as it was
type Mark = 'succeed' | 'warn' | 'fail' | 'skip';

// One note below the plan's rows: its mark, and its words
interface Note {
  mark: Mark;
  words: Words;
}

// One row of the plan: its label, and its value
type Row = readonly [Word, Words];

// How wide the rows' labels are padded, so their values start in line
const LABEL_WIDTH = 13;

/**
 * Says what a found connection reads and from where, in a few words: `DATABASE_URL in .env.local
 * and .env`, or `PGHOST, PGDATABASE and PGUSER in your shell`.
 *
 * @param found - The connection, by its variables and files.
 * @returns The words, the variables and files marked.
 */
export function foundWords({ variables, files }: Found): Words {
  return say`${joinedWords(variables.map(asVariable))} in ${files.length === 0 ? 'your shell' : joinedWords(files.map(asPath))}`;
}

/**
 * Gives the lines shown above "Write it?": what would be written, where, for which engine, how the
 * environment reaches the database, what the `.gitignore` gets, and the notes a person should
 * read before saying yes, unless an earlier question showed them.
 *
 * @param plan - What init plans to write ({@link Plan}).
 * @param withNotes - Whether to give the notes too; left out: yes.
 * @returns The lines, as the summary styles them.
 */
export function planLines(plan: Plan, withNotes = true): Line[] {
  // The rows, the `.gitignore`'s new lines among them, then the notes
  const adding =
    plan.git.found === 'repository' ? plan.git.files.filter(({ status }) => status === 'add') : [];
  const gitignore: Row[] =
    adding.length === 0
      ? []
      : [[asPath('.gitignore'), say`gets ${joinedWords(adding.map(({ file }) => asPath(file)))}`]];
  return [
    say`bfloo init will write ${asPath(plan.config)}`,
    ...[...rows(plan), ...gitignore].map(rowLine),
    ...(withNotes ? planNotes(plan) : [])
  ];
}

/**
 * Gives the notes about what was found, a line each, for a question that comes before the plan is
 * whole, such as the variable's when no address was found: files that can't be read, addresses
 * passed over, where it looked, and what else holds an address.
 *
 * @param plan - What init plans to write ({@link Plan}).
 * @returns The lines, each its mark and its words.
 */
export function planNotes(plan: Plan): Line[] {
  return notesBefore(plan).map(noteLine);
}

/**
 * Renders what a run of `bfloo init` came to, on stdout:
 *
 * - the first line, `✓ Wrote` the config, or `– Would write` it with `--dry-run`;
 * - its rows (engine, database, environment) and the notes about what was found, unless the person
 *   confirmed the plan, which showed them;
 * - what git says and init did, a line each, marked as the spinner's tasks are;
 * - with `--dry-run`, the file's text, then that nothing was written;
 * - otherwise what to run next, from the project's folder: the commands; when no address was found,
 *   the line to add first, or the file to make readable.
 *
 * @param plan - What init planned ({@link Plan}).
 * @param ending - How the run ended ({@link Ending}).
 * @returns The lines to print.
 */
export function renderInit(plan: Plan, ending: Ending): Text {
  // 1. What was written, and how, unless the person saw it already
  const first: Line = ending.written
    ? hung([mark('succeed'), ' '], ['Wrote ', asPath(plan.config)])
    : hung([mark('skip'), ' '], ['Would write ', asPath(plan.config)]);
  const shown = ending.confirmed
    ? []
    : [...rows(plan).map(rowLine), ...notesBefore(plan).map(noteLine)];

  // 2. What git said, and init did
  const git = gitNotes(plan).map(noteLine);

  // 3. With `--dry-run`, the file's text, never wrapped, as it would be written, and that nothing
  // was written; otherwise what's next
  const after: Line[] = ending.written
    ? nextLines(plan)
    : [
        [],
        ...ending.text
          .replace(/\n$/, '')
          .split('\n')
          .map((line): Line => (line === '' ? [] : verbatim([`  ${line}`]))),
        [],
        ['Nothing written (--dry-run).']
      ];
  return [first, ...shown, ...git, ...after];
}

/** One `.env` file in `bfloo init --json`'s `git.files`. */
export interface JsonFileGit {
  /** The file, from the project's folder. */
  file: string;
  /**
   * What git says, and init did, as {@link FileGit} has it; a line still to be added is `added`
   * once a run wrote it, `would_add` in a dry run.
   */
  status: Exclude<FileGit['status'], 'add'> | 'would_add';
  /** Why it failed, when it did. */
  message?: string;
}

/** What git says of the project in `bfloo init --json`. */
export interface JsonGit {
  /** Whether the project is in a repository, git isn't installed, or git couldn't answer. */
  status: 'repository' | 'outside' | 'no_git' | 'unreadable';
  /** What git said, when it couldn't answer. */
  message?: string;
  /** Each `.env` file the config lists, in a repository; none otherwise. */
  files: JsonFileGit[];
  /** The rule that keeps `bfloo/config.yaml` itself out of git; `null` when none does. */
  config_ignored_by: string | null;
}

/** A connection by its variables and files, in `bfloo init --json`. */
export interface JsonFound {
  /** The variables it reads. */
  variables: string[];
  /** The `.env` files that set them; none when the shell does. */
  files: string[];
}

/** What `bfloo init` found and chose for the connection, in `--json`. */
export interface JsonInitConnection extends JsonFound {
  /**
   * Where it was found: `.env` files, the shell, or nowhere, when its variable is to be set in its
   * file, as `variables` and `files` name them.
   */
  found: Plan['source'];
  /** The others holding the same address, folded into it. */
  also_set: JsonFound[];
  /** The others holding another address, not used; edit the config's connection to use one. */
  alternatives: JsonFound[];
  /** The whole addresses passed over as not PostgreSQL's, by name, and where; never a value. */
  passed_over: JsonPassedOver[];
  /** The `.env` files looked in that can't be read, and why. */
  unreadable: JsonUnreadable[];
  /** The `.env` files above the project that set an address, when it has none of its own. */
  elsewhere: JsonElsewhere[];
}

/** A whole address passed over as not PostgreSQL's, in `bfloo init --json`. */
export interface JsonPassedOver {
  /** The variable's name. */
  name: string;
  /** The `.env` file that sets it; `null` when the shell does. */
  file: string | null;
}

/** A `.env` file that can't be read, in `bfloo init --json`. */
export interface JsonUnreadable {
  /** The file, from the project's folder. */
  file: string;
  /** Why, in a few words. */
  reason: string;
}

/** A `.env` file above the project that sets an address, in `bfloo init --json`. */
export interface JsonElsewhere {
  /** The file, from the project's folder: `../../.env`. */
  file: string;
  /** The variables it sets the address with. */
  variables: string[];
}

/** The database engine a project is set up for, in `bfloo init --json`. */
export interface JsonEngine {
  /** The engine: PostgreSQL, the only one bfloo works with (as of 2026-10-20). */
  name: 'postgresql';
  /** Its major version, as bfloo works with it: `16`. */
  version: string;
}

/** The document `bfloo init --json` gives once it could plan the config. */
export interface InitJson {
  /** The project's folder, absolute. */
  project: string;
  /** The config's path, from the folder bfloo ran in. */
  config: string;
  /** Whether the config was written: `false` with `--dry-run`. */
  written: boolean;
  /** The database engine and major version the project is set up for. */
  engine: JsonEngine;
  /** The database's name. */
  database: string;
  /** The environment's name. */
  environment: string;
  /** The connection, as found and chosen. */
  connection: JsonInitConnection;
  /** What git says, and init did with the `.gitignore`. */
  git: JsonGit;
  /**
   * The commands to run next, from the project's folder. With no address found, set the
   * connection's variable in its file first: `connection.found` is `none`.
   */
  next: string[];
  /** The config's text, with `--dry-run`; left out otherwise. */
  text?: string;
}

/**
 * The same facts as {@link renderInit}, as the data of `bfloo init --json` ({@link InitJson}):
 * names, files and paths, never a value.
 *
 * @param plan - What init planned ({@link Plan}).
 * @param ending - How the run ended ({@link Ending}).
 * @returns The document.
 */
export function initJson(plan: Plan, ending: Ending): InitJson {
  // 1. What git says, and init did, a line still to be added named as the run ended it
  const git: JsonGit =
    plan.git.found === 'repository'
      ? {
          status: 'repository',
          files: plan.git.files.map(({ file, status, message }) => ({
            file,
            status: status === 'add' ? (ending.written ? 'added' : 'would_add') : status,
            ...(message === undefined ? {} : { message: plain(message) })
          })),
          config_ignored_by: plan.git.configIgnoredBy ?? null
        }
      : {
          status: plan.git.found,
          ...(plan.git.found === 'unreadable' ? { message: plan.git.message } : {}),
          files: [],
          config_ignored_by: null
        };

  // 2. The document, field by field, the text only for a dry run
  const found = (each: Found): JsonFound => ({ variables: each.variables, files: each.files });
  return {
    project: plan.root,
    config: plan.config,
    written: ending.written,
    engine: { name: 'postgresql', version: String(SUPPORTED_MAJOR) },
    database: plan.database,
    environment: plan.environment,
    connection: {
      found: plan.source,
      ...found(plan.found),
      also_set: plan.alsoSet.map(found),
      alternatives: plan.alternatives.map(found),
      passed_over: plan.passedOver.map(({ name, file }) => ({ name, file: file ?? null })),
      unreadable: plan.unreadable.map(({ file, reason }) => ({ file, reason })),
      elsewhere: plan.elsewhere.map(({ file, variables }) => ({ file, variables }))
    },
    git,
    next: NEXT_COMMANDS.map(({ command }) => command).filter(
      (command) => plan.source !== 'none' || command !== 'bfloo env'
    ),
    ...(ending.written ? {} : { text: ending.text })
  };
}

/**
 * Says that a config is here already, as `bfloo init` refuses to start another: how to see what
 * it reads and test it, and how to add to it.
 *
 * @param config - The config's path, as shown.
 * @returns The lines.
 */
export function existsWords(config: string): Words[] {
  return [
    say`${asPath(config)} is here already.`,
    say`${asCommand('bfloo env')} shows what it reads and ${asCommand('bfloo ping')} tests it; to add a database or an environment, edit it: ${CONFIG_DOCS}`
  ];
}

/**
 * Says that the folder belongs to a project above it, where bfloo works already, and which a
 * project here would hide.
 *
 * @param folder - The other project's folder, as shown: `.` for the folder bfloo runs in.
 * @param config - Its config's path, as shown.
 * @returns The lines.
 */
export function insideWords(folder: string, config: string): Words[] {
  const where = folder === '.' ? ['here'] : say`in ${asPath(folder)}`;
  return [
    say`This folder already belongs to the bfloo project ${where} (${asPath(config)}).`,
    say`bfloo works from here: run ${asCommand('bfloo ping')}. A second project here would hide that one.`,
    say`To add a database or an environment, edit ${asPath(config)}.`
  ];
}

// A mark in the spinner's slot, styled as that mark, as the summary's lines start with
const mark = (key: Mark) => ({ text: markSlot(key), style: key });

// A note as a line of the summary: its mark, then its words, carrying on under them
const noteLine = ({ mark: key, words }: Note): Line => hung([mark(key), ' '], words);

// A row as a line of the plan: indented, its label padded so the values start in line, a value
// carrying on under its start
const rowLine = ([label, value]: Row): Line => columnLine(['  ', label], 2 + LABEL_WIDTH, value);

// A list of variables as a sentence lists them: `A`, `A and B`, `A, B and C`
const variablesWords = (variables: readonly string[]) => joinedWords(variables.map(asVariable));

// A list of files as a sentence lists them, by `and` or the word given
const filesWords = (files: readonly string[], last = 'and') => joinedWords(files.map(asPath), last);

// The files looked in that couldn't be read for a reason worth a word: a folder named `.env`, a
// virtualenv, is no file to read and is left unsaid
function unreadableFiles(plan: Plan): Plan['unreadable'] {
  return plan.unreadable.filter(({ code }) => code !== 'EISDIR');
}

// The project's `.gitignore` as shown: from where bfloo runs, its folder named when it isn't there
function gitignoreOf(plan: Plan): Word {
  return asPath(plan.where === '.' ? '.gitignore' : `${plan.where}/.gitignore`);
}

// The plan's rows: the engine, the database, and how the environment reads its variables, in the
// order of its files, or from the shell, or from the file the person is to set them in
function rows(plan: Plan): Row[] {
  // 1. Where the variables are read from
  const { found } = plan;
  const where =
    found.files.length === 0
      ? ['your shell']
      : sentence(
          found.files.flatMap((file, at) => (at === 0 ? [asPath(file)] : [', then ', asPath(file)]))
        );

  // 2. With no address found: not set yet, or a file that exists and can't be read (a file that
  // doesn't exist is no file looked in, so it is not set yet)
  const unset =
    plan.source !== 'none'
      ? ''
      : unreadableFiles(plan).length > 0
        ? " (can't be read)"
        : ' (not set yet)';
  return [
    ['engine', [`PostgreSQL ${SUPPORTED_MAJOR}`]],
    ['database', [plan.database]],
    [
      'environment',
      say`${plan.environment} reads ${variablesWords(found.variables)} from ${where}${unset}`
    ]
  ];
}

// The notes about what was found, which a person reads before saying yes: what couldn't be read,
// what wasn't used and why, where the address goes, what else holds one, and who else needs it
function notesBefore(plan: Plan): Note[] {
  // 1. Files that couldn't be read
  const notes: Note[] = unreadableFiles(plan).map(({ file, reason }) => ({
    mark: 'warn',
    words: say`${asPath(file)} can't be read: ${reason}, so it wasn't looked in`
  }));

  // 2. Addresses passed over as another database's; one in the shell that the config reads hides
  // the file's value while it is set, so it is said as a warning
  for (const { name, file } of plan.passedOver) {
    const hides =
      file === undefined && plan.source === 'files' && plan.found.variables.includes(name);
    notes.push(
      hides
        ? {
            mark: 'warn',
            words: say`${asVariable(name)} in your shell isn't a PostgreSQL address, and hides the one in ${filesWords(plan.found.files)} while it is set`
          }
        : {
            mark: 'skip',
            words: say`${asVariable(name)} in ${file === undefined ? 'your shell' : asPath(file)} isn't a PostgreSQL address, so it wasn't used`
          }
    );
  }

  // 3. Nothing found: where it looked, why `.env` was passed over, and an address above
  if (plan.source === 'none') {
    const looked =
      unreadableFiles(plan).length > 0
        ? ['the files bfloo could read, or your shell']
        : joinedWords([...GUESSED_ENV_FILES.map(asPath), 'your shell'], 'or');
    notes.push({ mark: 'skip', words: say`No PostgreSQL address in ${looked}` });
  }
  if (plan.envPassedOver !== undefined) {
    const why = plan.envPassedOver === 'folder' ? 'is a folder' : 'is committed to git';
    notes.push({
      mark: 'skip',
      words: say`${asPath(ENV_FILE)} ${why}, so the address goes in ${asPath(LOCAL_ENV_FILE)}`
    });
  }
  for (const { file, variables } of plan.elsewhere) {
    notes.push({
      mark: 'skip',
      words: say`${asPath(file)} sets ${variablesWords(variables)}: list it in ${asKey('env_files')} if bfloo should read it`
    });
  }

  // 4. The others found: the same address under other names, or another address, not used
  if (plan.alsoSet.length > 0) {
    const names = plan.alsoSet.flatMap(({ variables }, at) =>
      at === 0 ? [variablesWords(variables)] : [', and in ', variablesWords(variables)]
    );
    notes.push({ mark: 'skip', words: say`Same address also in ${sentence(names)}` });
  }
  for (const other of plan.alternatives) {
    notes.push({
      mark: 'skip',
      words: say`Also found ${foundWords(other)}, not used: edit the connection in ${asPath(plan.config)} to use it`
    });
  }

  // 5. Variables from the shell alone, which a committed config asks everyone to set
  if (plan.source === 'shell') {
    notes.push({
      mark: 'warn',
      words: say`Teammates and CI need ${variablesWords(plan.found.variables)} set in their shell too`
    });
  }
  return notes;
}

// What git says, and init did, a note each, files that came to the same grouped in one
function gitNotes(plan: Plan): Note[] {
  // 1. No repository, no git, or git that couldn't answer: a failure, unless `--no-gitignore`
  // asked for the `.gitignore` to be left alone anyway
  const { git } = plan;
  const gitignore = gitignoreOf(plan);
  if (git.found === 'outside') {
    return [{ mark: 'skip', words: say`Not in a git repository: ${gitignore} left alone` }];
  }
  if (git.found === 'no_git') {
    return [{ mark: 'skip', words: say`git isn't installed: ${gitignore} not checked` }];
  }
  if (git.found === 'unreadable') {
    return [
      plan.leaveGitignore
        ? { mark: 'skip', words: say`git couldn't answer: ${git.message}` }
        : {
            mark: 'fail',
            words: say`git couldn't answer, so ${gitignore} wasn't changed: ${git.message}`
          }
    ];
  }

  // 2. The files git keeps out already, and those whose lines were added, or would be
  const filesThat = (status: FileGit['status']) =>
    git.files.filter((file) => file.status === status).map(({ file }) => file);
  const notes: Note[] = [];
  const ignored = filesThat('ignored');
  if (ignored.length > 0) {
    const verb = ignored.length === 1 ? 'is' : 'are';
    notes.push({ mark: 'succeed', words: say`${filesWords(ignored)} ${verb} kept out of git` });
  }
  const added = filesThat('added');
  if (added.length > 0) {
    notes.push({
      mark: 'succeed',
      words: git.created
        ? say`Made ${gitignore} with ${filesWords(added)}`
        : say`Added ${filesWords(added)} to ${gitignore}`
    });
  }
  const adding = filesThat('add');
  if (adding.length > 0) {
    notes.push({ mark: 'skip', words: say`Would add ${filesWords(adding)} to ${gitignore}` });
  }

  // 3. Those left with `--no-gitignore`, and those that failed, with what to do
  const left = filesThat('left');
  if (left.length > 0) {
    notes.push({
      mark: 'warn',
      words: say`Left ${gitignore} alone (--no-gitignore): add ${filesWords(left)} to it`
    });
  }
  for (const { file, message } of git.files.filter(({ status }) => status === 'failed')) {
    notes.push({
      mark: 'fail',
      words: say`Couldn't keep ${asPath(file)} out of git: ${message ?? []} Add it to ${gitignore} yourself before you commit.`
    });
  }

  // 4. A tracked file, which ignoring wouldn't change, and the config kept out of git itself
  notes.push(...filesThat('tracked').map((file) => trackedNote(plan, file)));
  if (git.configIgnoredBy !== undefined) {
    notes.push({
      mark: 'warn',
      words: say`git keeps ${asPath(plan.config)} out, by ${git.configIgnoredBy}: it won't be committed`
    });
  }
  return notes;
}

// What to do about a `.env` file git tracks: with no address found, keep the password out of it;
// the file the address is read from, move it whole to `.env.local`, which the config must then
// list and git keep out; another, which a file before it overrides, rotate the password its
// history keeps
function trackedNote(plan: Plan, file: string): Note {
  // 1. What to do, by what the file holds
  const variables = variablesWords(plan.found.variables);
  const local = asPath(LOCAL_ENV_FILE);
  const todo =
    plan.source === 'none'
      ? 'keep the password out of it, in a file git ignores'
      : file === plan.found.files[0] && file !== LOCAL_ENV_FILE
        ? say`if it holds a password, move ${variables} to ${local}, list ${local} in ${asKey('env_files')}, keep it out of git, and rotate the password, as git's history keeps it`
        : "if it holds a password, rotate it, as git's history keeps it";

  // 2. Said as a warning
  return { mark: 'warn', words: say`${asPath(file)} is committed to git: ${todo}` };
}

// What to run next, from the project's folder: the commands; with no address found, the line to
// add first and then the ping; with a file that couldn't be read, that file first
function nextLines(plan: Plan): Line[] {
  // 1. Where: the project's folder, when bfloo ran elsewhere; the commands lined up, what each
  // does carrying on under its start
  const heading = plan.where === '.' ? ['Next:'] : say`Next, in ${asPath(plan.where)}:`;
  const width = Math.max(...NEXT_COMMANDS.map(({ command }) => command.length)) + 4;
  const command = ({ command: name, does }: (typeof NEXT_COMMANDS)[number]) =>
    columnLine([asCommand(name)], width, [does]);

  // 2. An address found: the commands
  if (plan.source !== 'none') {
    return [[], heading, ...NEXT_COMMANDS.map((each): Line => ['  ', ...command(each)])];
  }

  // 3. None, and a file couldn't be read: that file first, then where each variable comes from
  const unreadable = unreadableFiles(plan);
  if (unreadable.length > 0) {
    return [
      [],
      heading,
      hung(
        ['  1. '],
        say`Make ${filesWords(unreadable.map(({ file }) => file))} readable: bfloo couldn't look in it`
      ),
      ...NEXT_COMMANDS.map((each, at): Line => [`  ${at + 2}. `, ...command(each)])
    ];
  }

  // 4. None: the line to add, never wrapped, as it is copied, then the ping
  const variable = asVariable(plan.found.variables[0] ?? '');
  const ping = NEXT_COMMANDS.find(({ command: name }) => name === 'bfloo ping');
  return [
    [],
    heading,
    hung(['  1. '], say`Add ${variable} to ${asPath(plan.found.files[0] ?? '')}:`),
    verbatim(say`       ${variable}=${PLACEHOLDER_ADDRESS}`),
    ...(ping === undefined ? [] : [['  2. ', ...command(ping)]])
  ];
}
