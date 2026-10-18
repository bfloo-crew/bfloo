// What `bfloo` takes: its commands, one entry each, and the options of `bfloo` itself. The parsing
// in `run` and the help in `help` read both from here, so they can't disagree about a command

import { ENV } from '../commands/env/command.ts';
import type { Outcome } from '../output/terminal.ts';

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
  /** What the option does, in one line of the help. */
  description: string;
}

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
}

/** A command, as `bfloo <name>`. */
export interface Command {
  /** What it does, in one line of `bfloo --help` and at the top of its own help. */
  summary: string;
  /**
   * Its options, by long name, in the order its help lists them. Every command takes `--help`
   * ({@link HELP_OPTION}) as well, so it isn't listed here.
   */
  options: Readonly<Record<string, CommandOption>>;
  /**
   * Does the command's work. Called only once its options parsed, and never for `--help`.
   *
   * @param values - Its options, as given.
   * @param context - What the run was given besides its arguments.
   * @returns What it ended with.
   */
  run: (values: OptionValues, context: Context) => Promise<Outcome>;
}

/** The help switch, `-h` or `--help`: shows the help of `bfloo`, or of the command before it. */
export const HELP_OPTION: CommandOption = {
  type: 'boolean',
  short: 'h',
  description: 'Show this help'
};

/**
 * The options of `bfloo` itself, given with no command.
 *
 * | Option    | Does                                |
 * | --------- | ----------------------------------- |
 * | `help`    | {@link HELP_OPTION}: shows the help |
 * | `version` | Shows the version                   |
 *
 * Given together, `--help` wins.
 */
export const GLOBAL_OPTIONS: Readonly<Record<string, CommandOption>> = {
  help: HELP_OPTION,
  version: { type: 'boolean', description: "Show bfloo's version" }
};

/**
 * Every option a command takes: its own, in their order, then {@link HELP_OPTION}.
 *
 * @param command - The command.
 * @returns The options, by long name.
 */
export function commandOptions(command: Command): Readonly<Record<string, CommandOption>> {
  return { ...command.options, help: HELP_OPTION };
}

/** Every command, by the name typed after `bfloo`, in the order `bfloo --help` lists them. */
export const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([['env', ENV]]);
