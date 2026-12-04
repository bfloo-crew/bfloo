// The options `bfloo` itself takes, the one every command takes, and `--json` for those that give
// JSON: read by `run` to parse a call and by `help` to list them, from these definitions

import type { Command, CommandOption, CommandOptions, Format, OptionValues } from './types.ts';

/** The help switch, `-h` or `--help`: shows the help of `bfloo`, or of the command before it. */
export const HELP_OPTION: CommandOption = {
  type: 'boolean',
  short: 'h',
  description: 'Show this help'
};

/**
 * The JSON switch, `--json`, for a command that can give its result as JSON: one line on stdout
 * for scripts and agents (docs/architecture.md, "Output"). A command lists it among its own
 * options, and reads it with {@link formatOf}.
 */
export const JSON_OPTION: CommandOption = {
  type: 'boolean',
  description: 'Print it as JSON, for scripts and agents'
};

/**
 * An option as the help and an error write it: `--env <name>` for an option that takes a value,
 * named as the help shows it (`<value>` when its declaration names none), `--json` for a switch.
 *
 * @param name - The option's long name.
 * @param option - The option, as its command declares it.
 * @returns The text, without its letter.
 */
export function optionLabel(name: string, option: CommandOption): string {
  return option.type === 'string' ? `--${name} <${option.value ?? 'value'}>` : `--${name}`;
}

/**
 * The form a command was asked to give its result in, from its options.
 *
 * @param values - The command's options, as given.
 * @returns `json` when `--json` was given, `text` otherwise.
 */
export function formatOf(values: OptionValues): Format {
  return values.json === true ? 'json' : 'text';
}

/**
 * The form a call asks for, from its arguments as typed: for a call that is refused before its
 * options are known, which {@link formatOf} reads. `--json` counts wherever it stands, also where an
 * option's value should be (`--env --json`), as `parse` never takes it for one; a misspelt one, or
 * one given a value (`--json=1`), asks for nothing.
 *
 * @param args - The arguments after `bfloo`.
 * @returns `json` when `--json` is among them, `text` otherwise.
 */
export function formatAsked(args: readonly string[]): Format {
  return args.includes('--json') ? 'json' : 'text';
}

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
