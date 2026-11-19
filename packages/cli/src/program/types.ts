// What a command of `bfloo` is: its options, what a run is given, and what it does. The parsing in
// `run` and the help in `help` read commands in this one shape, so they can't disagree about one

import type { Answer, Progress, ProgressOptions, Question } from '@bfloo/terminal';
import type { Words } from '@bfloo/words';

import type { Outcome } from '../output/types.ts';

/** An option, written `--name`, and `-x` too when it has a {@link CommandOption.short} letter. */
export interface CommandOption {
  /** `boolean` for a switch, as `--help`; `string` for an option that takes a value. */
  type: 'boolean' | 'string';
  /** One letter for `-x`, beside `--name`. Left out: the long form only. */
  short?: string;
  /**
   * What a `string` option's value is, shown in the help as `--env <name>`. Left out: `<value>`.
   */
  value?: string;
  /**
   * What the option does, in one line of the help: text, or words where it names a path, a
   * variable, a command or a key (`say`).
   */
  description: string | Words;
  /**
   * Whether a call must give it. The help marks it `(required)` after its description; the check
   * that refuses a call without it is the command's own. Left out: the option may be left out.
   */
  required?: boolean;
}

/** Options by long name, in the order the help lists them. */
export type CommandOptions = Readonly<Record<string, CommandOption>>;

/**
 * The options a command was given, by long name: `true` for a switch, the text for a value, and
 * absent when the option wasn't given.
 */
export type OptionValues = Readonly<Record<string, string | boolean | undefined>>;

/**
 * What a run is given besides its arguments, read once where the program starts (main.ts), so the
 * code below it never reaches for the process itself.
 */
export interface Context {
  /** The folder bfloo runs in, absolute. */
  cwd: string;
  /** The process's environment: the shell's variables, CI's secrets. */
  shell: Readonly<Record<string, string | undefined>>;
  /**
   * Starts a progress on stderr, the spinner of `@bfloo/terminal`, for a person to watch a slow
   * step; a command run with `--json` never starts one. main.ts stops it when the run is cut
   * short: a signal (Ctrl+C, SIGTERM, SIGHUP), a crash, or the process ending any other way. Left
   * out, as a spec leaves it: nothing is shown.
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
}

/** The form a command gives its result in: `text` for a person, `json` with `--json`. */
export type Format = 'text' | 'json';

/** A command, as `bfloo <name>`. */
export interface Command {
  /** What it does, in one line of `bfloo --help` and at the top of its own help. */
  summary: string;
  /**
   * Its options, by long name, in the order its help lists them. Every command takes `--help`
   * (`HELP_OPTION`) as well, so it isn't listed here.
   */
  options: CommandOptions;
  /**
   * Does the command's work. Called only once its options parsed, and never for `--help`.
   *
   * @param values - Its options, as given.
   * @param context - What the run was given besides its arguments.
   * @returns What it ended with.
   */
  run: (values: OptionValues, context: Context) => Promise<Outcome>;
}
