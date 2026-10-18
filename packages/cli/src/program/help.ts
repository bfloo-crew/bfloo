// The help `bfloo --help` and `bfloo <command> --help` print, written from the commands and
// options as they are declared, so no command or option can be added without its help

import type { Line, Text } from '../output/terminal.ts';
import { type Command, type CommandOption, commandOptions, GLOBAL_OPTIONS } from './types.ts';

/**
 * The help of `bfloo` itself: how to call it, each command with its summary, and the options of
 * `bfloo` itself.
 *
 * @param commands - The commands, in the order to list them.
 * @returns The help's lines, its headings in bold.
 */
export function help(commands: ReadonlyMap<string, Command>): Text {
  const rows = [...commands].map(([name, command]) => [name, command.summary] as const);
  return [
    usage('bfloo <command> [options]'),
    [],
    ...section('Commands', rows),
    [],
    ...section('Options', optionRows(GLOBAL_OPTIONS)),
    [],
    ["Run 'bfloo <command> --help' for a command's options."]
  ];
}

/**
 * The help of one command: how to call it, its summary, and every option it takes, `--help`
 * included.
 *
 * @param name - The command's name, as typed after `bfloo`.
 * @param command - The command.
 * @returns The help's lines, its headings in bold.
 */
export function commandHelp(name: string, command: Command): Text {
  return [
    usage(`bfloo ${name} [options]`),
    [],
    [command.summary],
    [],
    ...section('Options', optionRows(commandOptions(command)))
  ];
}

function usage(call: string): Line {
  return [{ text: 'Usage:', style: 'bold' }, ` ${call}`];
}

function section(title: string, rows: readonly (readonly [string, string])[]): Text {
  return [[{ text: `${title}:`, style: 'bold' }], ...columns(rows)];
}

function columns(rows: readonly (readonly [string, string])[]): Text {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => [`  ${left.padEnd(width)}  ${right}`]);
}

// An option with no letter starts with four spaces, the width of `-h, `, so every `--name` starts
// in the same column and the eye runs down the long names
function optionRows(
  options: Readonly<Record<string, CommandOption>>
): (readonly [string, string])[] {
  return Object.entries(options).map(([name, option]) => {
    const short = option.short === undefined ? '    ' : `-${option.short}, `;
    const value = option.type === 'string' ? ` <${option.value ?? 'value'}>` : '';
    return [`${short}--${name}${value}`, option.description] as const;
  });
}
