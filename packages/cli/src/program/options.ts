// The options `bfloo` itself takes, and the one every command takes: read by `run` to parse a call
// and by `help` to list them, from this one table

import type { Command, CommandOption, CommandOptions } from './types.ts';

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
export const GLOBAL_OPTIONS: CommandOptions = {
  help: HELP_OPTION,
  version: { type: 'boolean', description: "Show bfloo's version" }
};

/**
 * Every option a command takes: its own, in their order, then {@link HELP_OPTION}.
 *
 * @param command - The command.
 * @returns The options, by long name.
 */
export function commandOptions(command: Command): CommandOptions {
  return { ...command.options, help: HELP_OPTION };
}
