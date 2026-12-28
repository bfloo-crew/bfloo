// What a command of `bfloo` is: its options, what a run is given, and what it does. The parsing in
// `run` and the help in `help` read commands in this one shape, so they can't disagree about one

import type { Answer, Progress, ProgressOptions, Question } from '@bfloo/terminal';
import type { Words } from '@bfloo/words';

import type { ExitCode, Outcome } from '../output/types.ts';

/**
 * An option, written `--name`, and `-x` too when it has a {@link CommandOption.short} letter.
 */
export interface CommandOption {
  /**
   * `boolean` for a switch, as `--help`; `string` for an option that takes a value.
   */
  type: 'boolean' | 'string';

  /**
   * One letter for `-x`, beside `--name`.
   * If left out: the long form only.
   */
  short?: string;

  /**
   * What a `string` option's value is, shown in the help as `--env <name>`.
   * If left out: `<value>`.
   */
  value?: string;

  /**
   * What the option does, in one line of the help: text, or words where it names a path, a
   * variable, a command or a key (`say`).
   */
  description: string | Words;

  /**
   * Whether a call must give it. The help lists it under Required, apart from the options that
   * may be left out; the check that refuses a call without it is the command's own. Left out:
   * the option may be left out.
   */
  required?: boolean;
}

/**
 * Options by long name, in the order the help lists them.
 */
export type CommandOptions = Readonly<Record<string, CommandOption>>;

/**
 * The options a command was given, by long name: `true` for a switch, the text for a value, and
 * absent when the option wasn't given.
 */
export type OptionValues = Readonly<Record<string, string | boolean | undefined>>;

/**
 * What a command needs from the outside world, besides its options: the folder it runs in, the
 * environment variables, and ways to show progress and ask questions.
 *
 * main.ts builds it once, from the real process. Commands use what they are handed here, never
 * `process.cwd()` or `process.env`, so a spec can run one with any folder and any variables.
 */
export interface Context {
  /**
   * The folder bfloo runs in, absolute.
   */
  cwd: string;

  /**
   * The process's environment: the shell's variables, CI's secrets.
   */
  shell: Readonly<Record<string, string | undefined>>;

  /**
   * Starts a progress on stderr, the spinner of `@bfloo/terminal`, for a person to watch a slow
   * step; a command run with `--json` never starts one. main.ts stops it when the run is cut
   * short: a signal (Ctrl+C, SIGTERM, SIGHUP), a crash, or the process ending any other way; its
   * handlers are set as the program starts, for every run, not as a progress starts. Left out, as
   * a spec leaves it: nothing is shown.
   */
  progress?: (options?: ProgressOptions) => Progress;

  /**
   * Asks the person a question at the terminal, as `@bfloo/terminal`'s kinds make one
   * (`textQuestion`, `confirmQuestion`, `chooseQuestion`), and gives the answer. Ctrl+C at a
   * question ends the run, as at any other time.
   *
   * **Problems:** the input ended before an answer (Ctrl+D, a closed stdin).
   *
   * Given only where a person can answer (`wantsQuestions`): stdin and stderr both terminals,
   * outside CI; and never to a command run with `--json` (`run`). Left out, as on a pipe, in CI,
   * or in a spec: the command takes its options and its guesses instead. It throws, as a bug,
   * when asked while a progress the command started still runs, or while another question
   * waits.
   */
  ask?: <Value>(question: Question<Value>) => Promise<Answer<Value>>;

  /**
   * Reads the file with the licence texts of everything inside the program, which a build puts
   * into it (`LICENCES_FILE`), and gives its text; `undefined` where there is none, as in a run
   * from source. It is read only when a command asks, so that no other one waits for it. Left out,
   * as a spec leaves it: the same as none.
   */
  licences?: () => Promise<string | undefined>;
}

/**
 * The form a command gives its result in: `text` for a person, `json` with `--json` flag used.
 */
export type Format = 'text' | 'json';

/**
 * What one exit code means for a command, as its help says it on one line: the code, and a few
 * words ("1", "a danger").
 */
export type ExitCodeMeaning = readonly [code: ExitCode, meaning: string];

/**
 * A command, as `bfloo <name>`.
 */
export interface Command {
  /**
   * What it does, in one line of `bfloo --help` and after `bfloo <name>:` at the top of its own
   * help: lowercase, an imperative ("replay a pull request's migrations"), no full stop.
   */
  summary: string;

  /**
   * Calls that work, each written as typed, `bfloo <name> ...`, for the help's Examples; a spec
   * holds each to the command's options.
   */
  examples: readonly string[];

  /**
   * What each exit code the command can end with means, in a few words each, for the help's Exit
   * codes line (the crash's `3` is left out).
   */
  exitCodes: readonly ExitCodeMeaning[];

  /**
   * Its options, by long name, in the order its help lists them. Every command takes `--help`
   * (`HELP_OPTION`) as well, so it isn't listed here.
   */
  options: CommandOptions;

  /**
   * Names a call may give an option that the command does not take, by the name as typed (long,
   * without its dashes), each with the option the command calls it (`base`: `deployed`), for the
   * wrong call's "Did you mean": spelling would not find it, as the name is a former one or one
   * likely to be mistaken. The name stays refused, never an alias (as of 2026-11-23). Left out:
   * none.
   */
  misnamed?: Readonly<Record<string, string>>;

  /**
   * Does the command's work. Called only once its options parsed, and never for `--help`.
   *
   * @param values - Its options, as given.
   * @param context - What the run was given besides its arguments.
   * @returns What it ended with.
   */
  run: (values: OptionValues, context: Context) => Promise<Outcome>;
}
